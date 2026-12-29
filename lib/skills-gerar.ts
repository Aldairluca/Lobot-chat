/**
 * Rascunho de skill a partir de uma conversa: a IA lê as perguntas, as respostas e as consultas feitas e devolve
 * nome, descrição e passos, com o período e as lojas fixos da conversa trocados por {período} e {lojas}.
 * Sem a chave da API (ou se a IA devolver algo fora do formato), o rascunho usa as próprias perguntas.
 * A pessoa sempre revisa antes de salvar.
 */
import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { textoLojas, textoPeriodo, textoFiltros, origemDe } from './fontes';
import { pares, tituloSimples, type MensagemRelatorio } from './relatorio';
import { limparSkill, MARCA_LOJAS, MARCA_PERIODO, MAX_NOME, MAX_PASSOS, validarSkill, type DadosSkill } from './skills-texto';

const MAX_RESPOSTA = 1500;

const INSTRUCOES = [
  'Você transforma uma conversa do Lobot (assistente de dados de uma loja de materiais de construção, que consulta o ERP CISS)',
  'em uma SKILL: um roteiro reutilizável que repete a mesma análise depois, com outro período ou outra loja.',
  '',
  'Você recebe, em JSON, as perguntas que trouxeram dados, um trecho de cada resposta e as consultas feitas (origem,',
  'período, lojas, filtros). Devolva SÓ um objeto JSON, sem texto em volta, assim:',
  '{"nome": "...", "descricao": "...", "usaPeriodo": true, "usaLojas": false, "passos": ["...", "..."]}',
  '',
  'Regras:',
  `- nome: curto (até ${MAX_NOME} caracteres), em forma de título, sem a palavra "skill". Ex.: "Fechamento da semana".`,
  '- descricao: uma frase dizendo o que a skill mostra.',
  `- passos: de 1 a ${MAX_PASSOS}, um por pergunta útil, na ordem da conversa. Cada passo é uma instrução clara e completa,`,
  '  que se entende sozinha (sem "isso", "o anterior"), no imperativo: "Mostre…", "Compare…", "Liste…".',
  `- Troque o período da conversa (datas, "semana passada", "dezembro") por ${MARCA_PERIODO}, e as lojas escolhidas por ${MARCA_LOJAS}.`,
  '  Ex.: "Mostre o faturamento por loja {período}, {lojas}." Comparações com o período anterior continuam relativas',
  '  ("compare com o mesmo intervalo do ano anterior"), sem datas.',
  `- usaPeriodo = true se algum passo tem ${MARCA_PERIODO}; usaLojas = true se algum passo tem ${MARCA_LOJAS}. Se a conversa`,
  '  foi de todas as lojas, não use {lojas}.',
  '- Mantenha o que é a essência da análise (top 10, por quantidade, um grupo de produtos, um vendedor).',
  '- Nunca copie números dos resultados (valores, totais) para os passos.',
  '- Ignore agradecimentos, correções de rumo e perguntas repetidas.',
].join('\n');

function lerObjeto(texto: string): unknown {
  const ini = texto.indexOf('{');
  const fim = texto.lastIndexOf('}');
  if (ini < 0 || fim <= ini) return null;
  try {
    return JSON.parse(texto.slice(ini, fim + 1));
  } catch {
    return null;
  }
}

/** Rascunho sem IA: as perguntas como passos. */
export function rascunhoSimples(mensagens: MensagemRelatorio[]): DadosSkill | null {
  const ps = pares(mensagens);
  if (!ps.length) return null;
  return limparSkill({
    nome: tituloSimples(ps[0].pergunta).slice(0, MAX_NOME),
    descricao: '',
    passos: ps.slice(0, MAX_PASSOS).map((p) => p.pergunta),
    usaPeriodo: false,
    usaLojas: false,
  });
}

/** Rascunho com a IA; cai no simples se não houver chave, der erro ou vier fora do formato. */
export async function gerarRascunho(mensagens: MensagemRelatorio[]): Promise<{ rascunho: DadosSkill; comIa: boolean } | null> {
  const simples = rascunhoSimples(mensagens);
  if (!simples) return null;
  if (!process.env.ANTHROPIC_API_KEY) return { rascunho: simples, comIa: false };
  const entrada = pares(mensagens)
    .slice(0, 12)
    .map((p, i) => ({
      item: i + 1,
      pergunta: p.pergunta,
      resposta: p.resposta.slice(0, MAX_RESPOSTA),
      consultas: (p.fontes ?? []).map((f) => ({
        origem: origemDe(f),
        periodo: f.periodos.map(textoPeriodo).join(' e ') || 'sem período',
        lojas: textoLojas(f),
        filtros: textoFiltros(f),
      })),
    }));
  try {
    const resp = await new Anthropic().messages.create({
      model: process.env.CLAUDE_MODEL || 'claude-sonnet-5-5',
      max_tokens: 4000,
      system: INSTRUCOES,
      messages: [{ role: 'user', content: JSON.stringify(entrada) }],
    });
    const texto = resp.content
      .filter((b): b is Anthropic.TextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('');
    const json = lerObjeto(texto);
    const d = json && typeof json === 'object' ? limparSkill(json as Partial<DadosSkill>) : null;
    if (!d || validarSkill(d)) {
      console.error('[lobot-chat] skill: a IA não devolveu um rascunho válido; usando as perguntas da conversa.');
      return { rascunho: simples, comIa: false };
    }
    return { rascunho: d, comIa: true };
  } catch (e) {
    console.error('[lobot-chat] skill:', e instanceof Error ? e.message : String(e));
    return { rascunho: simples, comIa: false };
  }
}
