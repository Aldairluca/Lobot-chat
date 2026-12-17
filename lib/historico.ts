/**
 * Histórico de mudanças nos especialistas (perfis do perfis.yaml): quem mudou, quando e o quê.
 * Gravado no SQLite do servidor (lib/banco.ts). Nunca é apagado pela tela.
 */
import 'server-only';
import { banco } from './banco';

export interface RegistroHistorico {
  id: number;
  quando: string;
  autor: string;
  perfil: string;
  acao: string;
  resumo: string;
}

const ROTULOS: Record<string, string> = {
  especialista: 'nome do especialista',
  instrucoes: 'instruções',
  modulos: 'módulos',
  lojas: 'lojas',
  ver_vendedores: 'vê vendedores',
  ver_desconto: 'vê desconto',
  ver_margem: 'vê margem',
  ver_faturamento: 'vê faturamento',
  vendedor: 'código do vendedor',
  ferramentas: 'ferramentas',
};

function valor(v: unknown): string {
  if (v === undefined || v === null) return '—';
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (Array.isArray(v)) return v.join(', ') || '—';
  return String(v);
}

/** Texto curto do que mudou entre duas versões de um perfil (ex.: "ferramentas: −faturamento_margem"). */
export function resumirMudanca(antes: Record<string, unknown> | null, depois: Record<string, unknown> | null): string {
  if (!antes) return 'criado';
  if (!depois) return 'apagado';
  const partes: string[] = [];
  for (const [campo, rotulo] of Object.entries(ROTULOS)) {
    const a = antes[campo];
    const d = depois[campo];
    if (JSON.stringify(a ?? null) === JSON.stringify(d ?? null)) continue;
    if (campo === 'instrucoes') {
      partes.push('instruções alteradas');
    } else if (campo === 'ferramentas' && (Array.isArray(a) || Array.isArray(d))) {
      if (!Array.isArray(a)) partes.push('ferramentas: passou a ter lista própria');
      else if (!Array.isArray(d)) partes.push('ferramentas: todas as do módulo');
      else {
        const tirou = a.filter((x) => !d.includes(x)).map((x) => `−${x}`);
        const pos = d.filter((x) => !a.includes(x)).map((x) => `+${x}`);
        partes.push(`ferramentas: ${[...pos, ...tirou].join(', ')}`);
      }
    } else {
      partes.push(`${rotulo}: ${valor(a)} → ${valor(d)}`);
    }
  }
  return partes.join('; ') || 'sem mudança';
}

export function registrar(
  autor: string,
  perfil: string,
  acao: string,
  resumo: string,
  antes?: unknown,
  depois?: unknown,
): void {
  banco()
    .prepare('INSERT INTO historico_perfis (quando, autor, perfil, acao, resumo, antes, depois) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(
      new Date().toISOString(),
      autor.toLowerCase(),
      perfil,
      acao,
      resumo,
      antes === undefined ? null : JSON.stringify(antes),
      depois === undefined ? null : JSON.stringify(depois),
    );
}

export function listarHistorico(perfil?: string, limite = 100): RegistroHistorico[] {
  const db = banco();
  const sql = `SELECT id, quando, autor, perfil, acao, resumo FROM historico_perfis
               ${perfil ? 'WHERE perfil = ?' : ''} ORDER BY id DESC LIMIT ?`;
  const args = perfil ? [perfil, limite] : [limite];
  return db.prepare(sql).all(...args) as unknown as RegistroHistorico[];
}
