/**
 * Leitura e gravação do config/perfis.yaml do Lobot (em LOBOT_DIR), para a tela de usuários.
 *
 * O chat só mexe na lista `usuarios` de cada perfil. Permissões (módulos, lojas, ver_*, especialista) continuam
 * sendo editadas à mão no arquivo. A gravação mantém os comentários, guarda uma cópia em perfis.yaml.bak e confere
 * as regras do Lobot antes de salvar: um arquivo inválido faria o Lobot não abrir para ninguém.
 */
import 'server-only';
import { copyFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isMap, isScalar, isSeq, parseDocument, type Document, type YAMLSeq } from 'yaml';

export interface PerfilResumo {
  perfil: string;
  especialista: string | null;
  usuarios: string[];
}

/** Perfil que pode abrir a tela de usuários. */
export const PERFIL_ADMIN = 'admin';

/** Perfis usados pelos testes do Lobot (scripts/testar-perfis.ts): ficam fora da tela. */
const ehPerfilDeTeste = (nome: string) => nome.startsWith('teste-');

function arquivo(): string {
  const dir = process.env.LOBOT_DIR;
  if (!dir) throw new Error('LOBOT_DIR não está definido no .env.local do lobot-chat.');
  return path.join(dir, 'config', 'perfis.yaml');
}

function abrir(): Document {
  const doc = parseDocument(readFileSync(arquivo(), 'utf8'));
  if (doc.errors.length) throw new Error(`perfis.yaml com erro: ${doc.errors[0].message}`);
  if (!isSeq(doc.contents)) throw new Error('perfis.yaml não é uma lista de perfis.');
  return doc;
}

function itens(doc: Document) {
  return (doc.contents as YAMLSeq).items.filter(isMap);
}

function textoDe(v: unknown): string | null {
  const x = isScalar(v) ? v.value : v;
  return typeof x === 'string' && x.trim() ? x.trim() : null;
}

function usuariosDe(item: ReturnType<typeof itens>[number]): YAMLSeq | null {
  const u = item.get('usuarios', true);
  return isSeq(u) ? u : null;
}

function listar(doc: Document): PerfilResumo[] {
  return itens(doc).map((item) => ({
    perfil: textoDe(item.get('perfil', true)) ?? '',
    especialista: textoDe(item.get('especialista', true)),
    usuarios: (usuariosDe(item)?.items ?? []).map((u) => textoDe(u) ?? '').filter(Boolean),
  }));
}

/** Todos os perfis do arquivo (inclusive os de teste). */
export function lerPerfis(): PerfilResumo[] {
  return listar(abrir());
}

/** Perfis que aparecem na tela de usuários. */
export function perfisDaTela(): PerfilResumo[] {
  return lerPerfis().filter((p) => p.perfil && !ehPerfilDeTeste(p.perfil));
}

/** Nome do perfil do usuário, ou null se ele não está em nenhum. */
export function perfilDe(email: string, perfis = lerPerfis()): string | null {
  const e = email.trim().toLowerCase();
  return perfis.find((p) => p.usuarios.some((u) => u.toLowerCase() === e))?.perfil ?? null;
}

export function ehAdmin(email: string): boolean {
  try {
    return perfilDe(email) === PERFIL_ADMIN;
  } catch {
    return false;
  }
}

/**
 * Coloca o e-mail no perfil indicado (tirando de qualquer outro), ou tira de todos com perfil = null.
 * Recusa deixar um perfil sem usuários: o Lobot exige ao menos um e pararia de abrir para todos.
 */
export function definirPerfil(email: string, perfil: string | null): void {
  const e = email.trim().toLowerCase();
  const doc = abrir();
  const lista = itens(doc);

  if (perfil !== null && !lista.some((item) => textoDe(item.get('perfil', true)) === perfil)) {
    throw new Error(`O perfil "${perfil}" não existe no perfis.yaml.`);
  }

  for (const item of lista) {
    const nome = textoDe(item.get('perfil', true));
    const seq = usuariosDe(item);
    if (!seq || nome === perfil) continue;
    const antes = seq.items.length;
    seq.items = seq.items.filter((u) => (textoDe(u) ?? '').toLowerCase() !== e);
    if (seq.items.length === 0 && antes > 0) {
      throw new Error(
        `O perfil "${nome}" ficaria sem nenhum usuário, e o Lobot não aceita isso. `
          + 'Coloque outra pessoa nele antes, ou apague o perfil no perfis.yaml.',
      );
    }
  }

  if (perfil !== null) {
    const item = lista.find((i) => textoDe(i.get('perfil', true)) === perfil)!;
    const seq = usuariosDe(item);
    if (!seq) throw new Error(`O perfil "${perfil}" não tem a lista usuarios no perfis.yaml.`);
    if (!seq.items.some((u) => (textoDe(u) ?? '').toLowerCase() === e)) seq.add(doc.createNode(e));
  }

  // Confere: nenhum usuário em dois perfis (regra do Lobot).
  const vistos = new Set<string>();
  for (const p of listar(doc)) {
    for (const u of p.usuarios) {
      const k = u.toLowerCase();
      if (vistos.has(k)) throw new Error(`O usuário ${u} ficaria em mais de um perfil.`);
      vistos.add(k);
    }
  }

  const destino = arquivo();
  const temp = `${destino}.tmp`;
  copyFileSync(destino, `${destino}.bak`);
  // Mesmo estilo do arquivo escrito à mão: [a, b] sem espaços e sem quebrar listas longas.
  writeFileSync(temp, doc.toString({ flowCollectionPadding: false, lineWidth: 0 }), 'utf8');
  renameSync(temp, destino);
}
