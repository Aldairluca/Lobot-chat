/**
 * Grupos de especialista das perguntas sugeridas (lobot_sugestoes.especialista). Vendedores e gerentes têm um
 * perfil por pessoa/loja no perfis.yaml (vendedor-13279, gestor-matriz); as sugestões são do grupo inteiro.
 * Sem 'server-only': usado também nas telas.
 */

export interface Grupo {
  id: string;
  nome: string;
}

export const GRUPOS: Grupo[] = [
  { id: 'vendedor', nome: 'Vendedor' },
  { id: 'gestor', nome: 'Gestor de loja' },
  { id: 'financeiro', nome: 'Financeiro' },
  { id: 'logistica', nome: 'Logística' },
  { id: 'compras', nome: 'Compras' },
  { id: 'fiscal', nome: 'Fiscal' },
  { id: 'admin', nome: 'Diretoria / admin' },
];

/** Grupo de um perfil do perfis.yaml. Perfil fora dos grupos conhecidos é o seu próprio grupo. */
export function grupoDoPerfil(perfil: string): string {
  if (/^vendedor-/.test(perfil)) return 'vendedor';
  if (/^gestor-/.test(perfil)) return 'gestor';
  return perfil;
}

export function nomeDoGrupo(id: string): string {
  return GRUPOS.find((g) => g.id === id)?.nome ?? id;
}

/** Ícones disponíveis nos cards (nome guardado no banco → emoji mostrado). */
export const ICONES: Record<string, string> = {
  vendas: '📈',
  dinheiro: '💰',
  estoque: '📦',
  ranking: '🏆',
  clientes: '👥',
  entrega: '🚚',
  calendario: '📅',
  transferencia: '🔄',
  alerta: '⚠️',
  busca: '🔎',
  documento: '🧾',
  comparar: '⚖️',
};

export function emojiDo(icone: string | null | undefined): string {
  return (icone && ICONES[icone]) || '💬';
}

/** Trecho entre colchetes que a pessoa precisa completar (ex.: "[código ou nome]"), ou null. */
export function placeholderDe(pergunta: string): { inicio: number; fim: number } | null {
  const m = /\[[^\]]+\]/.exec(pergunta);
  return m ? { inicio: m.index, fim: m.index + m[0].length } : null;
}
