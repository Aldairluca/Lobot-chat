/**
 * Título automático das conversas: a IA lê a conversa e dá um tópico curto ("Faturamento da Manoa em dezembro") no
 * lugar da primeira pergunta cortada. Roda depois de salvar a resposta, sem atrasar o chat, na 1ª, 3ª e 6ª pergunta
 * (a conversa pode mudar de assunto). Se a IA falhar ou devolver algo estranho, o título fica como está.
 * O prefixo do teste do admin ("[Teste · Vendedor] ") é mantido.
 */
import 'server-only';
import Anthropic from '@anthropic-ai/sdk';
import { definirTitulo, lerConversa } from './conversas';

/** Em quais perguntas (contando as do usuário) o título é refeito. */
export const PERGUNTAS_QUE_RETITULAM = [1, 3, 6];
const MAX_TITULO = 60;
const MAX_TRECHO = 400;
const PREFIXO_TESTE = /^\[Teste · [^\]]+\] /;

const INSTRUCOES = [
  'Você dá títulos a conversas do Lobot, o assistente de dados de uma loja de materiais de construção (vendas, estoque,',
  'entregas, transferências, clientes). Leia a conversa e responda SÓ com o título: de 3 a 7 palavras, em português,',
  'sem aspas, sem ponto final, sem emoji. Diga o assunto principal e, se houver, o recorte (loja, período, produto).',
  'Exemplos: Faturamento da Manoa em dezembro · Itens parados no estoque do CD · Transferências pendentes para a Matriz.',
  'Se a conversa mudou de assunto, use o assunto mais recente. Nunca coloque números de resultado (valores, totais).',
].join('\n');

/** Limpa o que a IA devolveu; null se não servir como título. */
export function limparTitulo(texto: string): string | null {
  const t = texto
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
    ?.replace(/^(t[íi]tulo:\s*)/i, '')
    .replace(/^["'“”«»*#\s]+|["'“”«»*.\s]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!t || t.length < 3 || t.length > MAX_TITULO) return null;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/** Refaz o título se a conversa acabou de chegar a uma das perguntas de PERGUNTAS_QUE_RETITULAM. */
export async function atualizarTitulo(id: string): Promise<void> {
  if (!process.env.ANTHROPIC_API_KEY) return;
  const c = lerConversa(id);
  if (!c) return;
  const perguntas = c.mensagens.filter((m) => m.papel === 'usuario').length;
  if (!PERGUNTAS_QUE_RETITULAM.includes(perguntas)) return;
  const validas = c.mensagens.filter((m) => !m.erro);
  if (!validas.some((m) => m.papel === 'lobot')) return;
  const conversa = validas
    .slice(-8)
    .map((m) => `${m.papel === 'usuario' ? 'Usuário' : 'Lobot'}: ${m.texto.replace(/\s+/g, ' ').slice(0, MAX_TRECHO)}`)
    .join('\n');
  const resp = await new Anthropic().messages.create({
    model: process.env.CLAUDE_MODEL_TITULO || process.env.CLAUDE_MODEL || 'claude-sonnet-5-5',
    max_tokens: 1000,
    system: INSTRUCOES,
    messages: [{ role: 'user', content: conversa }],
  });
  const texto = resp.content
    .filter((b): b is Anthropic.TextBlock => b.type === 'text')
    .map((b) => b.text)
    .join('');
  const titulo = limparTitulo(texto);
  if (!titulo) return;
  const prefixo = c.titulo.match(PREFIXO_TESTE)?.[0] ?? '';
  definirTitulo(id, prefixo + titulo);
}
