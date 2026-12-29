import { NextResponse } from 'next/server';
import { anexosDe, carregarAnexos } from '@/lib/arquivos';
import { idArquivoValido, MAX_POR_CONVERSA, MAX_POR_PERGUNTA } from '@/lib/arquivos-texto';
import { abrirPedido, fecharPedido, idValido } from '@/lib/acrescimos';
import { MAX_MENSAGENS, MAX_TEXTO, responder, type Mensagem } from '@/lib/chat';
import { donoDa, lerConversa, salvarTroca } from '@/lib/conversas';
import { semSql } from '@/lib/fontes';
import { nomeDoGrupo } from '@/lib/grupos';
import { ehAdmin, usuarioParaTestar } from '@/lib/perfis';
import { proximasLigadas } from '@/lib/proximas-servidor';
import { contarUso, lerSkill, podeUsar } from '@/lib/skills';
import { grupoDoUsuario } from '@/lib/sugestoes';
import { atualizarTitulo } from '@/lib/titulos';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 180;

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
  // Skill rodada a partir da tela inicial: a mensagem já vem montada; aqui só liga o modo de vários passos.
  let skillId: string | null = null;
  // Id do pedido, para a pessoa acrescentar informações enquanto o Lobot pensa (/api/chat/acrescentar).
  let pedidoId: string | null = null;
  // Ids dos anexos de cada pergunta (a nova e as anteriores da conversa): conferidos e lidos do servidor abaixo.
  let idsAnexos: string[][] = [];
  try {
    const corpo = await req.json();
    if (idValido(corpo?.pedidoId)) pedidoId = corpo.pedidoId;
    if (typeof corpo?.skillId === 'string' && corpo.skillId) skillId = corpo.skillId;
    if (typeof corpo?.comoGrupo === 'string' && corpo.comoGrupo) comoGrupo = corpo.comoGrupo;
    if (typeof corpo?.conversaId === 'string' && corpo.conversaId) conversaId = corpo.conversaId;
    type Recebida = Mensagem & { arquivos?: unknown };
    const recebidas: Recebida[] = (Array.isArray(corpo?.mensagens) ? corpo.mensagens : [])
      .filter((m: Recebida) => (m?.papel === 'usuario' || m?.papel === 'lobot') && typeof m.texto === 'string' && m.texto.trim())
      .slice(-MAX_MENSAGENS);
    mensagens = recebidas.map((m) => ({ papel: m.papel, texto: m.texto.slice(0, MAX_TEXTO) }));
    idsAnexos = recebidas.map((m) =>
      m.papel === 'usuario' && Array.isArray(m.arquivos) ? [...new Set(m.arquivos.filter(idArquivoValido))].slice(0, MAX_POR_PERGUNTA) : [],
    );
  } catch {
    return NextResponse.json({ erro: 'Pedido inválido.' }, { status: 400 });
  }
  if (!mensagens.length || mensagens[mensagens.length - 1].papel !== 'usuario') {
    return NextResponse.json({ erro: 'Escreva uma pergunta.' }, { status: 400 });
  }
  // A conversa precisa começar pelo usuário.
  while (mensagens.length && mensagens[0].papel !== 'usuario') {
    mensagens.shift();
    idsAnexos.shift();
  }
  if (new Set(idsAnexos.flat()).size > MAX_POR_CONVERSA) {
    return NextResponse.json(
      { erro: `Uma conversa aceita até ${MAX_POR_CONVERSA} arquivos. Comece uma conversa nova para mandar mais.` },
      { status: 400 },
    );
  }
  // Só os anexos desta pessoa (o id de outra pessoa é ignorado), lidos do servidor.
  idsAnexos.forEach((ids, i) => {
    if (ids.length) {
      const anexos = carregarAnexos(ids, user.email!);
      if (anexos.length) mensagens[i].anexos = anexos;
    }
  });
  const anexosDaPergunta = anexosDe(idsAnexos[idsAnexos.length - 1] ?? [], user.email);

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

  // Próximas perguntas: ligadas por grupo de especialista; o chip de relatório só depois de 3 respostas com dados.
  const grupo = comoGrupo ?? grupoDoUsuario(user.email);
  let respostasComDadosAntes = 0;
  if (conversaId && donoDa(conversaId) === user.email.toLowerCase()) {
    respostasComDadosAntes = lerConversa(conversaId)?.mensagens.filter((m) => m.papel === 'lobot' && !m.erro && m.ferramentas?.length).length ?? 0;
  }
  // A skill só vale (modo de vários passos e contagem de uso) se a pessoa pode usá-la.
  const skill = skillId ? lerSkill(skillId) : null;
  const rotina = !!skill && podeUsar(skill, user.email, grupoDoUsuario(user.email), ehAdmin(user.email));
  if (rotina) contarUso(skill!.id);
  if (pedidoId) abrirPedido(pedidoId, user.email);
  let resposta;
  let acrescimos: { usados: string[]; naoUsados: string[]; parado: boolean } = { usados: [], naoUsados: [], parado: false };
  try {
    resposta = await responder(usuarioLobot, mensagens, {
      proximas: grupo ? proximasLigadas(grupo) : false,
      respostasComDadosAntes,
      rotina,
      ...(pedidoId ? { pedido: pedidoId } : {}),
    });
  } finally {
    if (pedidoId) acrescimos = fecharPedido(pedidoId);
  }
  // A pessoa parou a análise: nada é salvo (a pergunta volta para o campo dela).
  if (acrescimos.parado) return NextResponse.json({ parado: true, conversaId });
  // A pergunta guardada leva junto o que entrou na análise ("+ …"); o que chegou tarde volta para o campo.
  const pergunta = [mensagens[mensagens.length - 1].texto, ...acrescimos.usados.map((a) => `+ ${a}`)].join('\n\n');

  // Guarda a pergunta e a resposta (inclusive erro) sempre no nome de quem perguntou (no teste, o admin).
  try {
    conversaId = salvarTroca(user.email, conversaId, pergunta, resposta, prefixo, anexosDaPergunta);
    // Título automático pelo assunto, em segundo plano (não atrasa a resposta).
    if (!resposta.erro) {
      const id = conversaId;
      atualizarTitulo(id).catch((e) => console.error('[lobot-chat] título automático:', e instanceof Error ? e.message : String(e)));
    }
  } catch (e) {
    console.error('[lobot-chat] não salvei a conversa:', e instanceof Error ? e.message : String(e));
  }

  return resposta.erro
    ? NextResponse.json({ erro: resposta.texto, conversaId, pergunta, naoUsados: acrescimos.naoUsados }, { status: 500 })
    : NextResponse.json({
        texto: resposta.texto,
        ferramentas: resposta.ferramentas,
        proximas: resposta.proximas ?? [],
        // SQL e parâmetros brutos só para o admin.
        fontes: (ehAdmin(user.email) ? resposta.fontes : semSql(resposta.fontes)) ?? [],
        conversaId,
        pergunta,
        naoUsados: acrescimos.naoUsados,
      });
}

