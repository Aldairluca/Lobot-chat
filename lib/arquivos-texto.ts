/** Fotos e arquivos no chat: limites e tipos (usados na tela e no servidor). O resto fica em lib/arquivos.ts. */

export type TipoArquivo = 'imagem' | 'pdf' | 'planilha' | 'texto';

/** O que a tela e a conversa salva sabem de um anexo (o conteúdo fica no servidor). */
export interface AnexoInfo {
  id: string;
  nome: string;
  tipo: TipoArquivo;
}

export const MAX_POR_PERGUNTA = 5;
export const MAX_POR_CONVERSA = 10;
export const MAX_BYTES = 10 * 1024 * 1024;
/** A API do Claude aceita imagem de até 5 MB (a tela reduz a foto antes; isto vale se a redução falhar). */
export const MAX_BYTES_IMAGEM = 5 * 1024 * 1024;
export const MAX_PAGINAS_PDF = 100;
/** Planilha e texto viram texto para a IA: corta nesse tamanho, com aviso. */
export const MAX_LINHAS = 2000;
export const MAX_CARACTERES = 100_000;
/** Lado maior da foto depois da redução na tela. */
export const LADO_MAX_FOTO = 1600;

export const ACEITOS = 'image/jpeg,image/png,image/webp,application/pdf,.pdf,.xlsx,.csv,.txt';

export const idArquivoValido = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(id);

export function tamanhoLegivel(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`;
}
