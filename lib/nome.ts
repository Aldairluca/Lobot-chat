/** Primeiro nome a partir do e-mail ("amanda.silva@…" → "Amanda"); null se a parte do e-mail não parece um nome. */
const GENERICOS = new Set([
  'teste', 'test', 'admin', 'adm', 'contato', 'suporte', 'compras', 'financeiro', 'fiscal', 'logistica', 'vendas',
  'vendedor', 'gerente', 'gestor', 'loja', 'matriz', 'manoa', 'diretoria', 'ti', 'cd', 'caixa', 'estoque', 'rh',
]);

export function primeiroNome(email: string): string | null {
  const local = email.split('@')[0] ?? '';
  const parte = local.split(/[._\-+0-9]+/).find(Boolean) ?? '';
  if (parte.length < 3 || !/^[a-zà-ú]+$/i.test(parte) || GENERICOS.has(parte.toLowerCase())) return null;
  return parte.charAt(0).toUpperCase() + parte.slice(1).toLowerCase();
}
