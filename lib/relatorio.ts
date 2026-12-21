/**
 * Regras do "Montar relatório", usadas na tela e na API: que perguntas entram e a conferência do texto que a IA
 * reescreve (nenhum número novo, tabelas intactas).
 */
import type { Fonte } from './fontes';

export interface MensagemRelatorio {
  papel: 'usuario' | 'lobot';
  texto: string;
  ferramentas?: string[];
  fontes?: Fonte[];
  erro?: boolean;
}

/** Uma pergunta da conversa com a resposta que veio logo depois. */
export interface Par {
  pergunta: string;
  resposta: string;
  /** Consultas ao CISS da resposta (rodapé "Fontes e filtros utilizados"). */
  fontes?: Fonte[];
}

/** Um item pronto do relatório. */
export interface ItemRelatorio {
  titulo: string;
  texto: string;
}

/**
 * Só respostas com dados do CISS: recusa ("não tenho acesso"), pergunta de volta ("qual período?") e erro não
 * consultaram nenhuma ferramenta e ficam de fora.
 */
export function pares(mensagens: MensagemRelatorio[]): Par[] {
  const lista: Par[] = [];
  for (let i = 0; i < mensagens.length; i++) {
    const m = mensagens[i];
    const r = mensagens[i + 1];
    if (m.papel !== 'usuario' || r?.papel !== 'lobot' || r.erro || !r.ferramentas?.length) continue;
    lista.push({ pergunta: m.texto, resposta: r.texto, ...(r.fontes?.length ? { fontes: r.fontes } : {}) });
  }
  return lista;
}

/** Tira do fim da resposta os parágrafos que só oferecem mais coisa ("Quer ver por produto?"). */
export function semOfertas(texto: string): string {
  const partes = texto.trim().split(/\n\s*\n/);
  while (partes.length > 1 && /\?\s*$/.test(partes[partes.length - 1]) && !partes[partes.length - 1].includes('|')) partes.pop();
  return partes.join('\n\n');
}

/** Título simples a partir da pergunta, quando a IA não está disponível: sem "?" e com a primeira letra maiúscula. */
export function tituloSimples(pergunta: string): string {
  const t = pergunta.trim().replace(/\s*\?+\s*$/, '');
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 100);
}

/** Item sem a IA: título da pergunta e a resposta sem as ofertas do fim. */
export function itemOriginal(p: Par): ItemRelatorio {
  return { titulo: tituloSimples(p.pergunta), texto: semOfertas(p.resposta) };
}

/** Números do texto, normalizados ("1.255" e "1255" contam igual; "33,80" vira "33.80"). */
function numeros(texto: string): string[] {
  return (texto.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => {
    const partes = n.split(/[.,]/);
    if (partes.length === 1) return n;
    // Último grupo com 1 ou 2 dígitos = decimal; o resto é separador de milhar.
    const ultimo = partes[partes.length - 1];
    return ultimo.length <= 2 ? `${partes.slice(0, -1).join('')}.${ultimo}` : partes.join('');
  });
}

/** Linhas de tabela Markdown, sem espaços, para comparar. */
function linhasDeTabela(texto: string): string[] {
  return texto
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|'))
    .map((l) => l.replace(/\s+/g, ''));
}

/**
 * O texto reescrito pela IA pode ir para o relatório? Todo número dele (e do título) tem que existir na pergunta ou
 * na resposta original, e as tabelas têm que ser as mesmas, linha por linha. Devolve o motivo da recusa, ou null.
 */
export function motivoParaRecusar(original: Par, item: ItemRelatorio): string | null {
  if (!item.titulo?.trim() || !item.texto?.trim()) return 'vazio';
  const conhecidos = new Set([...numeros(original.pergunta), ...numeros(original.resposta)]);
  const novo = [...numeros(item.titulo), ...numeros(item.texto)].find((n) => !conhecidos.has(n));
  if (novo) return `número que não estava na resposta: ${novo}`;
  const antes = linhasDeTabela(original.resposta);
  const depois = linhasDeTabela(item.texto);
  if (antes.length !== depois.length || antes.some((l, i) => l !== depois[i])) return 'tabela alterada';
  return null;
}
