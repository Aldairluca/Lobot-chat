/**
 * "Próximas perguntas": 2 ou 3 sugestões de continuação que o modelo põe no fim da resposta, no bloco
 * <proximas>["…","…"]</proximas>. O servidor tira o bloco do texto ANTES de devolver ou salvar (não há streaming),
 * então ele nunca aparece na tela nem no relatório. Sem 'server-only': as regras são usadas também na tela.
 */

export const MAX_PROXIMAS = 3;
export const MAX_CARACTERES = 40;
/** Chip especial: abre o "Montar relatório" em vez de virar mensagem. */
export const CHIP_RELATORIO = 'Montar relatório disso';
/** Respostas com dados a partir das quais o chip de relatório pode aparecer. */
export const MIN_RESPOSTAS_RELATORIO = 3;
/** Roteiro do teste do admin: no lugar da pergunta, clica no primeiro chip da resposta anterior. */
export const PRIMEIRO_CHIP = '→ primeiro chip';

export interface Separado {
  texto: string;
  proximas: string[];
  /** Motivo de ter descartado o bloco (para o log do servidor), ou null. */
  problema: string | null;
}

const normalizar = (s: string) => s.toLocaleLowerCase('pt-BR').replace(/\s+/g, ' ').trim();

/**
 * Tira o bloco <proximas> do texto e lê a lista de forma tolerante. Também apaga um bloco sem fechamento (o texto
 * termina no "<proximas>"). Nunca lança erro: se algo vier errado, devolve o texto limpo e a lista vazia.
 */
export function separarProximas(bruto: string, opcoes: { permitirRelatorio: boolean; jaPerguntadas?: string[] }): Separado {
  const ini = bruto.search(/<proximas>/i);
  if (ini < 0) return { texto: bruto.trim(), proximas: [], problema: null };
  const texto = bruto.slice(0, ini).trim();
  const resto = bruto.slice(ini + '<proximas>'.length);
  const fim = resto.search(/<\/proximas>/i);
  const conteudo = (fim < 0 ? resto : resto.slice(0, fim)).trim();
  if (fim < 0) return { texto, proximas: [], problema: 'bloco <proximas> sem fechamento' };

  let lista: unknown;
  try {
    lista = JSON.parse(conteudo);
  } catch {
    // Tolerância: aspas tipográficas ou simples, vírgula sobrando.
    try {
      lista = JSON.parse(conteudo.replace(/[“”]/g, '"').replace(/'/g, '"').replace(/,\s*\]/, ']'));
    } catch {
      return { texto, proximas: [], problema: `JSON inválido em <proximas>: ${conteudo.slice(0, 120)}` };
    }
  }
  if (!Array.isArray(lista)) return { texto, proximas: [], problema: '<proximas> não é uma lista' };

  const perguntadas = new Set((opcoes.jaPerguntadas ?? []).map(normalizar));
  const vistas = new Set<string>();
  const proximas: string[] = [];
  for (const item of lista) {
    if (typeof item !== 'string') continue;
    let s = item.replace(/\s+/g, ' ').trim();
    if (!s) continue;
    if (s.length > MAX_CARACTERES) s = `${s.slice(0, MAX_CARACTERES - 1).trimEnd()}…`;
    const n = normalizar(s);
    if (vistas.has(n) || perguntadas.has(n)) continue;
    if (n === normalizar(CHIP_RELATORIO) && !opcoes.permitirRelatorio) continue;
    vistas.add(n);
    proximas.push(n === normalizar(CHIP_RELATORIO) ? CHIP_RELATORIO : s);
    if (proximas.length === MAX_PROXIMAS) break;
  }
  return { texto, proximas, problema: proximas.length ? null : lista.length ? 'nenhuma sugestão válida em <proximas>' : null };
}

/** Instrução para o modelo (vai no fim do prompt, junto do formato da resposta). */
export function instrucaoProximas(permitirRelatorio: boolean): string {
  return [
    '',
    '=== Próximas perguntas ===',
    'Depois do texto da resposta, termine com um bloco EXATAMENTE neste formato, numa linha só:',
    '<proximas>["Ver por loja","Comparar com o mês passado","Só os 10 maiores"]</proximas>',
    `- De 2 a 3 sugestões, cada uma com no máximo ${MAX_CARACTERES} caracteres, escritas como o usuário falaria.`,
    '- Devem continuar a pergunta atual. Varie os tipos: detalhar (por loja, cliente, vendedor, produto, dia);',
    '  comparar (mês anterior, mesmo período do ano passado, outra loja); filtrar/ordenar (só os acima de X, os 10',
    '  maiores, só os atrasados); próximo passo natural.',
    '- Só sugira o que ESTE especialista consegue responder com as ferramentas e o acesso que tem (respeite as',
    '  restrições do perfil: sem margem, sem faturamento, sem outra loja, sem outros vendedores, quando for o caso).',
    '- Não repita algo que já foi perguntado na conversa.',
    '- NÃO gere o bloco quando a resposta for um erro, quando você estiver pedindo esclarecimento ao usuário, quando',
    '  não tiver acesso ao que foi pedido, ou quando a mensagem for só saudação/agradecimento.',
    permitirRelatorio
      ? `- A conversa já tem várias respostas com dados: uma das sugestões pode ser "${CHIP_RELATORIO}".`
      : `- Não sugira "${CHIP_RELATORIO}" ainda.`,
    '- O bloco é lido pelo sistema e não aparece para o usuário: não o mencione no texto.',
  ].join('\n');
}
