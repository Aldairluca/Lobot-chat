/**
 * Fotos e arquivos anexados às perguntas. Ficam no próprio servidor (pasta ao lado do SQLite das conversas, ou
 * ARQUIVOS_DIR do .env.local), nunca no Supabase. A tabela lobot_arquivos diz de quem é cada um e em que conversa
 * entrou; ao apagar a conversa, os arquivos dela somem junto. Anexo que subiu e não foi enviado some em 24 h.
 *
 * O tipo é conferido pelo conteúdo (assinatura do arquivo), não só pela extensão. Planilha e texto viram texto aqui
 * (é isso que a IA lê); foto e PDF vão como estão.
 */
import 'server-only';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { banco } from './banco';
import {
  MAX_BYTES,
  MAX_BYTES_IMAGEM,
  MAX_CARACTERES,
  MAX_LINHAS,
  MAX_PAGINAS_PDF,
  tamanhoLegivel,
  type AnexoInfo,
  type TipoArquivo,
} from './arquivos-texto';

const SOLTO_MS = 24 * 60 * 60 * 1000;
const FAXINA_MS = 60 * 60 * 1000;

/** Recusa com mensagem para mostrar à pessoa. */
export class RecusaArquivo extends Error {}

export interface ArquivoSalvo extends AnexoInfo {
  dono: string;
  conversaId: string | null;
  mime: string;
  tamanho: number;
  texto: string | null;
}

/** Anexo pronto para ir à IA. */
export interface AnexoCarregado extends AnexoInfo {
  mime: string;
  base64?: string;
  texto?: string;
}

const g = globalThis as unknown as { __lobotArquivosFaxina?: number };

function pasta(): string {
  const db = process.env.CONVERSAS_DB || path.join(process.cwd(), 'dados', 'conversas.sqlite');
  const p = process.env.ARQUIVOS_DIR || path.join(path.dirname(db), 'arquivos');
  mkdirSync(p, { recursive: true });
  return p;
}

const caminho = (id: string) => path.join(pasta(), id);
const norm = (email: string) => email.trim().toLowerCase();

const extensao = (nome: string) => path.extname(nome).toLowerCase();

/** Tipo pelo conteúdo. null = não aceito. */
export function detectar(b: Buffer, nome: string): { tipo: TipoArquivo; mime: string } | null {
  const ext = extensao(nome);
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { tipo: 'imagem', mime: 'image/jpeg' };
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { tipo: 'imagem', mime: 'image/png' };
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { tipo: 'imagem', mime: 'image/webp' };
  if (b.toString('latin1', 0, 5) === '%PDF-') return { tipo: 'pdf', mime: 'application/pdf' };
  if (ext === '.xlsx' && b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04) {
    return { tipo: 'planilha', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  }
  // CSV e texto não têm assinatura: extensão certa e nada de byte nulo (arquivo binário renomeado).
  if ((ext === '.csv' || ext === '.txt') && !b.subarray(0, 8192).includes(0)) {
    return ext === '.csv' ? { tipo: 'planilha', mime: 'text/csv' } : { tipo: 'texto', mime: 'text/plain' };
  }
  return null;
}

/** UTF-8 (com ou sem BOM); se não for, Windows-1252 (o CSV que o Excel salva). */
export function decodificar(b: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('windows-1252').decode(b);
  }
}

/** Junta as linhas até o limite e avisa quando cortou. */
export function cortar(linhas: string[]): string {
  const saida: string[] = [];
  let total = 0;
  let usadas = 0;
  for (const l of linhas) {
    if (usadas >= MAX_LINHAS || total + l.length + 1 > MAX_CARACTERES) break;
    saida.push(l);
    total += l.length + 1;
    usadas++;
  }
  if (usadas < linhas.length) saida.push(`[arquivo cortado: mostrando ${usadas} de ${linhas.length} linhas]`);
  return saida.join('\n');
}

function valorCelula(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) {
    const d = String(v.getUTCDate()).padStart(2, '0');
    const m = String(v.getUTCMonth() + 1).padStart(2, '0');
    return `${d}/${m}/${v.getUTCFullYear()}`;
  }
  if (typeof v === 'object') {
    const o = v as { result?: unknown; text?: unknown; richText?: { text: string }[]; error?: unknown };
    if (o.richText) return o.richText.map((r) => r.text).join('');
    if (o.result !== undefined) return valorCelula(o.result);
    if (o.text !== undefined) return valorCelula(o.text);
    if (o.error !== undefined) return String(o.error);
    return '';
  }
  return String(v).replace(/\s+/g, ' ').trim();
}

async function textoDaPlanilha(b: Buffer): Promise<string> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(b as unknown as ArrayBuffer);
  } catch {
    throw new RecusaArquivo('Não consegui abrir essa planilha. Salve de novo no Excel como .xlsx (ou .csv) e tente outra vez.');
  }
  const linhas: string[] = [];
  wb.eachSheet((aba) => {
    if (aba.state && aba.state !== 'visible') return;
    const daAba: string[] = [];
    aba.eachRow({ includeEmpty: false }, (linha) => {
      const valores = (Array.isArray(linha.values) ? linha.values.slice(1) : []).map(valorCelula);
      while (valores.length && !valores[valores.length - 1]) valores.pop();
      if (valores.some(Boolean)) daAba.push(valores.join(' | '));
    });
    if (daAba.length) linhas.push(`Aba "${aba.name}" (${daAba.length} linhas):`, ...daAba);
  });
  return cortar(linhas);
}

/** Páginas do PDF (aproximado: conta os objetos de página que não estão compactados). */
function paginasPdf(b: Buffer): number {
  return (b.toString('latin1').match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
}

function limparNome(nome: string): string {
  const base = path.basename(nome.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f"<>|]/g, '').trim();
  return (base || 'arquivo').slice(0, 120);
}

/** Guarda um anexo novo (ainda sem conversa). */
export async function salvarArquivo(dono: string, nomeOriginal: string, b: Buffer): Promise<AnexoInfo> {
  faxina();
  const nome = limparNome(nomeOriginal);
  if (!b.length) throw new RecusaArquivo(`"${nome}" está vazio.`);
  if (b.length > MAX_BYTES) throw new RecusaArquivo(`"${nome}" tem ${tamanhoLegivel(b.length)}. O limite é ${tamanhoLegivel(MAX_BYTES)}.`);
  const tipo = detectar(b, nome);
  if (!tipo) throw new RecusaArquivo(`"${nome}" não é um tipo aceito. Mande foto (JPG, PNG, WEBP), PDF, Excel (.xlsx), CSV ou .txt.`);
  if (tipo.tipo === 'imagem' && b.length > MAX_BYTES_IMAGEM) {
    throw new RecusaArquivo(`A foto "${nome}" tem ${tamanhoLegivel(b.length)}. O limite para foto é ${tamanhoLegivel(MAX_BYTES_IMAGEM)}.`);
  }
  if (tipo.tipo === 'pdf' && paginasPdf(b) > MAX_PAGINAS_PDF) {
    throw new RecusaArquivo(`"${nome}" tem mais de ${MAX_PAGINAS_PDF} páginas. Mande só as páginas que interessam.`);
  }
  let texto: string | null = null;
  if (tipo.tipo === 'planilha') texto = tipo.mime === 'text/csv' ? cortar(decodificar(b).split(/\r?\n/).filter((l) => l.trim())) : await textoDaPlanilha(b);
  if (tipo.tipo === 'texto') texto = cortar(decodificar(b).split(/\r?\n/));
  if (texto !== null && !texto.trim()) throw new RecusaArquivo(`"${nome}" não tem nada escrito.`);

  const id = randomUUID();
  writeFileSync(caminho(id), b);
  banco()
    .prepare('INSERT INTO lobot_arquivos (id, dono, conversa_id, nome, tipo, mime, tamanho, texto, criado_em) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)')
    .run(id, norm(dono), nome, tipo.tipo, tipo.mime, b.length, texto, new Date().toISOString());
  return { id, nome, tipo: tipo.tipo };
}

export function lerArquivo(id: string): ArquivoSalvo | null {
  const r = banco()
    .prepare('SELECT id, dono, conversa_id AS conversaId, nome, tipo, mime, tamanho, texto FROM lobot_arquivos WHERE id = ?')
    .get(id) as unknown as ArquivoSalvo | undefined;
  return r ?? null;
}

export function bytesDo(id: string): Buffer | null {
  try {
    return readFileSync(caminho(id));
  } catch {
    return null;
  }
}

/** Anexos de quem pergunta, prontos para a IA (os de outra pessoa ou que sumiram ficam de fora). */
export function carregarAnexos(ids: string[], dono: string): AnexoCarregado[] {
  const u = norm(dono);
  const saida: AnexoCarregado[] = [];
  for (const id of ids) {
    const a = lerArquivo(id);
    if (!a || a.dono !== u) continue;
    if (a.tipo === 'imagem' || a.tipo === 'pdf') {
      const b = bytesDo(id);
      if (b) saida.push({ id, nome: a.nome, tipo: a.tipo, mime: a.mime, base64: b.toString('base64') });
    } else if (a.texto) {
      saida.push({ id, nome: a.nome, tipo: a.tipo, mime: a.mime, texto: a.texto });
    }
  }
  return saida;
}

/** Só os anexos que existem e são desta pessoa (para guardar na mensagem). */
export function anexosDe(ids: string[], dono: string): AnexoInfo[] {
  const u = norm(dono);
  return ids.flatMap((id) => {
    const a = lerArquivo(id);
    return a && a.dono === u ? [{ id: a.id, nome: a.nome, tipo: a.tipo }] : [];
  });
}

/** Liga os anexos à conversa (deixam de ser "soltos"). */
export function vincular(ids: string[], dono: string, conversaId: string): void {
  const st = banco().prepare('UPDATE lobot_arquivos SET conversa_id = ? WHERE id = ? AND dono = ? AND (conversa_id IS NULL OR conversa_id = ?)');
  for (const id of ids) st.run(conversaId, id, norm(dono), conversaId);
}

/** Tira um anexo que ainda não foi enviado (o ✕ na etiqueta). */
export function apagarSolto(id: string, dono: string): boolean {
  const r = banco().prepare('DELETE FROM lobot_arquivos WHERE id = ? AND dono = ? AND conversa_id IS NULL').run(id, norm(dono));
  if (!Number(r.changes)) return false;
  try {
    unlinkSync(caminho(id));
  } catch {
    /* já não estava lá */
  }
  return true;
}

/**
 * Apaga os anexos soltos há mais de 24 h e, da pasta, os arquivos sem registro (de conversas apagadas).
 * No máximo uma vez por hora, ou na hora com agora = true (depois de apagar conversa).
 */
export function faxina(agora = false): void {
  const t = Date.now();
  if (!agora && g.__lobotArquivosFaxina && t - g.__lobotArquivosFaxina < FAXINA_MS) return;
  g.__lobotArquivosFaxina = t;
  try {
    const db = banco();
    db.prepare('DELETE FROM lobot_arquivos WHERE conversa_id IS NULL AND criado_em < ?').run(new Date(t - SOLTO_MS).toISOString());
    const existem = new Set((db.prepare('SELECT id FROM lobot_arquivos').all() as unknown as { id: string }[]).map((r) => r.id));
    for (const f of readdirSync(pasta())) {
      if (!existem.has(f)) {
        try {
          unlinkSync(caminho(f));
        } catch {
          /* segue */
        }
      }
    }
  } catch (e) {
    console.error('[lobot-chat] faxina dos arquivos:', e);
  }
}
