import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { lerConversa } from '@/lib/conversas';
import { ehAdmin } from '@/lib/perfis';
import { itemOriginal, motivoParaRecusar, pares, type ItemRelatorio } from '@/lib/relatorio';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

const MAX_ITENS = 30;

const INSTRUCOES = [
  'Você prepara um relatório interno da Lobato Casa e Construção a partir de perguntas e respostas que já foram dadas.',
  'Para cada item recebido, devolva:',
  '- "titulo": um título de seção curto (até 80 caracteres), que descreve o conteúdo. NÃO é uma pergunta: sem "?",',
  '  sem "meu/minha/você". Se a loja ou o período aparecerem na pergunta ou na resposta, inclua.',
  '  Ex.: "Quais produtos estão com estoque zerado na minha loja?" -> "Produtos com estoque zerado — Matriz".',
  '- "texto": a resposta só com o que foi de fato mostrado (números, tabelas e conclusões), em tom de relatório,',
  '  impessoal (sem "você", "eu", "seu"). TIRE: o que não foi possível mostrar, consultar ou ver; falta de cadastro ou',
  '  de acesso; limitações, ressalvas e explicações de como foi calculado; ofertas e perguntas ao leitor ("Quer ver…?");',
  '  referências à conversa ("como eu disse", "acima").',
  'Regras rígidas:',
  '- Não invente, não arredonde e não recalcule números. Use só números que estão na resposta original, escritos igual.',
  '- Tabelas Markdown: copie exatamente iguais (mesmas linhas, colunas, textos e números).',
  '- Não junte nem separe itens: devolva a mesma quantidade, na mesma ordem.',
  'Responda APENAS com JSON: [{"titulo": "...", "texto": "..."}, ...]',
].join('\n');

/** Primeiro array JSON da resposta (a IA às vezes põe o JSON entre ```). */
function lerJson(texto: string): unknown {
  const ini = texto.indexOf('[');
  const fim = texto.lastIndexOf(']');
  if (ini < 0 || fim <= ini) return null;
  try {
    return JSON.parse(texto.slice(ini, fim + 1));
  } catch {
    return null;
  }
}

/**
 * Prepara os itens do relatório de uma conversa: título em forma de seção e resposta só com o que foi mostrado.
 * Item que a IA alterar (número novo, tabela diferente) volta ao texto original.
 */
export async function POST(req: Request) {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  const email = user?.email?.toLowerCase();
  if (!email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });

  const corpo = await req.json().catch(() => ({}));
  const id = typeof corpo?.id === 'string' ? corpo.id : '';
  const c = id ? lerConversa(id) : null;
  if (!c || (c.usuario !== email && !ehAdmin(email))) {
    return NextResponse.json({ erro: 'Conversa não encontrada.' }, { status: 404 });
  }

  const lista = pares(c.mensagens).slice(0, MAX_ITENS);
  const originais = lista.map(itemOriginal);
  if (!lista.length || !process.env.ANTHROPIC_API_KEY) {
    return NextResponse.json({ itens: originais, revisados: 0 });
  }

  try {
    const anthropic = new Anthropic();
    const resp = await anthropic.messages.create({
      model: process.env.CLAUDE_MODEL_RELATORIO || process.env.CLAUDE_MODEL || 'claude-sonnet-5-5',
      max_tokens: 16000,
      system: INSTRUCOES,
      messages: [{ role: 'user', content: JSON.stringify(lista.map((p, i) => ({ item: i + 1, pergunta: p.pergunta, resposta: p.resposta }))) }],
    });
    const texto = resp.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    const json = lerJson(texto);
    const novos = Array.isArray(json) && json.length === lista.length ? (json as ItemRelatorio[]) : null;
    if (!novos) {
      console.error('[lobot-chat] relatório: a IA não devolveu a lista esperada; usando as respostas originais.');
      return NextResponse.json({ itens: originais, revisados: 0 });
    }
    let revisados = 0;
    const itens = lista.map((p, i) => {
      const n = { titulo: String(novos[i]?.titulo ?? '').trim(), texto: String(novos[i]?.texto ?? '').trim() };
      const motivo = motivoParaRecusar(p, n);
      if (motivo) {
        console.error(`[lobot-chat] relatório: item ${i + 1} ficou com o texto original (${motivo}).`);
        return originais[i];
      }
      revisados++;
      return n;
    });
    return NextResponse.json({ itens, revisados });
  } catch (e) {
    console.error('[lobot-chat] relatório:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ itens: originais, revisados: 0 });
  }
}
