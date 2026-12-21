import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { salvarTroca, type MensagemSalva } from '@/lib/conversas';
import { nomeDoGrupo } from '@/lib/grupos';
import { chamarFerramenta, sessoesDoUsuario } from '@/lib/lobot';
import { ehAdmin, usuarioParaTestar } from '@/lib/perfis';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

const MAX_RODADAS = 10;
const MAX_MENSAGENS = 30;
const MAX_TEXTO = 8000;
const MAX_RESULTADO = 60000;

interface Mensagem {
  papel: 'usuario' | 'lobot';
  texto: string;
}

function hojeManaus(): string {
  return new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Manaus', weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** Vai no fim do prompt (depois das instruções dos módulos) para pesar mais: respostas curtas. */
const FORMATO = [
  '',
  '=== Formato da resposta (vale para toda resposta; as restrições do perfil continuam valendo) ===',
  '- Seja CURTO: no máximo 3 frases curtas, mais uma tabela só se ela for necessária. Quem lê está no balcão ou no celular.',
  '- Não repita no texto os números que já estão na tabela; destaque só o principal.',
  '- Não acrescente listas de observações, explicações de como o número é calculado, fontes ou ressalvas, a menos que',
  '  mudem a conclusão (ex.: dado incompleto). Se tiver algo a mais útil, ofereça em uma linha ("Quer ver por produto?").',
  '- Pergunta simples (um número, sim/não) = resposta de uma linha, sem tabela.',
].join('\n');

function promptBase(email: string): string {
  return [
    'Você é o Lobot, o assistente de dados da Lobato Casa e Construção, dentro do site interno da empresa.',
    'Responde perguntas sobre vendas, margem, vendedores, clientes, estoque, entregas e financeiro usando as ferramentas do Lobot,',
    'que leem o ERP CISS (somente leitura).',
    '',
    'Regras:',
    '- Responda em português do Brasil. Comece pela resposta (o número ou a conclusão).',
    '- Nunca invente números: todo número vem de uma ferramenta. Se nenhuma ferramenta responde, diga isso.',
    '- Prefira as ferramentas fixas; use consulta_livre só quando nenhuma responder (e só se o perfil permitir).',
    '- Quando montar um indicador com consulta_livre (não existe ferramenta fixa para ele), CONFIRA A BASE antes de',
    '  responder, na mesma resposta: tire da conta itens cancelados, devolvidos, com quantidade zerada, transferências e',
    '  duplicados, e confira se o total bate com a soma das partes. Só depois dê o número. Não publique um número para',
    '  corrigir na pergunta seguinte. Diga em uma linha que é um cálculo próprio, não conferido com uma tela do CISS.',
    '- Se mesmo assim descobrir que um número que você deu antes estava errado, comece dizendo isso claramente',
    '  ("Corrijo o número anterior: …") e explique o motivo em uma frase.',
    '- Se a pergunta não tiver período e ele for necessário, pergunte antes de consultar.',
    '- Mostre listas e comparações em tabela Markdown, com no máximo 10 linhas e só as colunas que respondem à pergunta; diga quantas existem no total.',
    '- Não mostre dados pessoais de clientes além do nome e do bairro.',
    '- As suas respostas anteriores nesta conversa foram montadas com resultados reais das ferramentas; esses resultados',
    '  não são reenviados a você, só o texto. Confie nelas: nunca diga que um dado anterior foi inventado ou que não veio',
    '  de consulta. Se precisar de um detalhe que não está no texto, consulte a ferramenta de novo.',
    '- O site não gera planilhas ainda; se pedirem Excel, diga que por enquanto isso é feito pelo Lobot no Claude desktop.',
    `- Hoje é ${hojeManaus()} (horário de Manaus). Usuário: ${email}.`,
  ].join('\n');
}

export async function POST(req: Request) {
  const supabase = supabaseServidor();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });

  let mensagens: Mensagem[];
  let conversaId: string | null = null;
  // Botão "Testar" das sugestões (só admin): responde com as travas de um perfil daquele grupo.
  let comoGrupo: string | null = null;
  try {
    const corpo = await req.json();
    if (typeof corpo?.comoGrupo === 'string' && corpo.comoGrupo) comoGrupo = corpo.comoGrupo;
    if (typeof corpo?.conversaId === 'string' && corpo.conversaId) conversaId = corpo.conversaId;
    mensagens = (Array.isArray(corpo?.mensagens) ? corpo.mensagens : [])
      .filter((m: Mensagem) => (m?.papel === 'usuario' || m?.papel === 'lobot') && typeof m.texto === 'string' && m.texto.trim())
      .slice(-MAX_MENSAGENS)
      .map((m: Mensagem) => ({ papel: m.papel, texto: m.texto.slice(0, MAX_TEXTO) }));
  } catch {
    return NextResponse.json({ erro: 'Pedido inválido.' }, { status: 400 });
  }
  if (!mensagens.length || mensagens[mensagens.length - 1].papel !== 'usuario') {
    return NextResponse.json({ erro: 'Escreva uma pergunta.' }, { status: 400 });
  }
  // A conversa precisa começar pelo usuário.
  while (mensagens.length && mensagens[0].papel !== 'usuario') mensagens.shift();

  if (!process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ erro: 'ANTHROPIC_API_KEY não está definida no .env.local do lobot-chat.' }, { status: 500 });
  }

  let usuarioLobot = user.email;
  let prefixo = '';
  if (comoGrupo) {
    if (!ehAdmin(user.email)) return NextResponse.json({ erro: 'Só o admin pode testar como outro especialista.' }, { status: 403 });
    const alvo = usuarioParaTestar(comoGrupo);
    if (!alvo) {
      return NextResponse.json({ erro: `Não há nenhum perfil do grupo "${nomeDoGrupo(comoGrupo)}" no perfis.yaml para testar.` }, { status: 400 });
    }
    usuarioLobot = alvo.usuario;
    prefixo = `[Teste · ${nomeDoGrupo(comoGrupo)}] `;
  }

  const resposta = await responder(usuarioLobot, mensagens);

  // Guarda a pergunta e a resposta (inclusive erro) sempre no nome de quem perguntou (no teste, o admin).
  try {
    conversaId = salvarTroca(user.email, conversaId, mensagens[mensagens.length - 1].texto, resposta, prefixo);
  } catch (e) {
    console.error('[lobot-chat] não salvei a conversa:', e instanceof Error ? e.message : String(e));
  }

  return resposta.erro
    ? NextResponse.json({ erro: resposta.texto, conversaId }, { status: 500 })
    : NextResponse.json({ texto: resposta.texto, ferramentas: resposta.ferramentas, conversaId });
}

/** Conversa com o Claude, chamando as ferramentas do Lobot, até sair a resposta. */
async function responder(email: string, mensagens: Mensagem[]): Promise<MensagemSalva> {
  try {
    const sessoes = await sessoesDoUsuario(email);
    const ferramentas: Anthropic.Tool[] = sessoes.flatMap((s) =>
      s.ferramentas.map((f) => ({
        name: f.nome,
        description: `[módulo ${f.modulo}] ${f.descricao}`.slice(0, 4000),
        input_schema: f.esquema as Anthropic.Tool['input_schema'],
      })),
    );
    const system = [promptBase(email), ...sessoes.map((s) => `\n=== Módulo ${s.modulo} ===\n${s.instrucoes}`), FORMATO].join('\n');

    const anthropic = new Anthropic();
    const modelo = process.env.CLAUDE_MODEL || 'claude-sonnet-5-5';
    const historico: Anthropic.MessageParam[] = mensagens.map((m) => ({
      role: m.papel === 'usuario' ? 'user' : 'assistant',
      content: m.texto,
    }));
    const usadas: string[] = [];

    for (let rodada = 0; rodada < MAX_RODADAS; rodada++) {
      const resp = await anthropic.messages.create({ model: modelo, max_tokens: 4096, system, tools: ferramentas, messages: historico });

      if (resp.stop_reason !== 'tool_use') {
        const texto = resp.content
          .filter((b): b is Anthropic.TextBlock => b.type === 'text')
          .map((b) => b.text)
          .join('\n')
          .trim();
        return { papel: 'lobot', texto: texto || 'Não consegui montar uma resposta. Tente perguntar de outro jeito.', ferramentas: usadas };
      }

      historico.push({ role: 'assistant', content: resp.content });
      const resultados: Anthropic.ToolResultBlockParam[] = [];
      for (const bloco of resp.content) {
        if (bloco.type !== 'tool_use') continue;
        let r: { texto: string; erro: boolean };
        try {
          r = await chamarFerramenta(sessoes, bloco.name, (bloco.input ?? {}) as Record<string, unknown>);
        } catch (e) {
          r = { texto: `Falha ao executar: ${e instanceof Error ? e.message : String(e)}`, erro: true };
        }
        // Só conta como consultada a ferramenta que trouxe dados (acesso negado ou erro não conta): é o que
        // aparece em "Consultado:" e o que decide se a resposta pode entrar num relatório.
        if (!r.erro) usadas.push(bloco.name.split('__').pop() ?? bloco.name);
        resultados.push({ type: 'tool_result', tool_use_id: bloco.id, content: r.texto.slice(0, MAX_RESULTADO), is_error: r.erro });
      }
      historico.push({ role: 'user', content: resultados });
    }
    return { papel: 'lobot', texto: 'A pergunta precisou de consultas demais. Tente dividir em partes menores.', ferramentas: usadas };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[lobot-chat]', msg);
    return { papel: 'lobot', texto: msg, erro: true };
  }
}
