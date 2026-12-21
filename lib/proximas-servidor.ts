/**
 * Próximas perguntas no servidor: liga/desliga por grupo de especialista (lobot_proximas_config, padrão ligado),
 * registro dos cliques nos chips (lobot_proximas_cliques) e os mais clicados para o admin.
 * As regras de acesso ficam nas rotas: cada pessoa grava só o próprio clique; só o admin lê e muda a configuração.
 */
import 'server-only';
import { randomUUID } from 'node:crypto';
import { banco } from './banco';
import { registrar } from './historico';
import { MAX_CARACTERES } from './proximas';

/** Sugestões de próxima pergunta ligadas para o grupo? (sem registro = ligadas) */
export function proximasLigadas(grupo: string): boolean {
  const l = banco().prepare('SELECT ativo FROM lobot_proximas_config WHERE especialista = ?').get(grupo) as unknown as
    | { ativo: number }
    | undefined;
  return l ? l.ativo === 1 : true;
}

export function configProximas(): Record<string, boolean> {
  const linhas = banco().prepare('SELECT especialista, ativo FROM lobot_proximas_config').all() as unknown as { especialista: string; ativo: number }[];
  return Object.fromEntries(linhas.map((l) => [l.especialista, l.ativo === 1]));
}

export function ligarProximas(grupo: string, ativo: boolean, autor: string): void {
  if (proximasLigadas(grupo) === ativo) return;
  banco()
    .prepare(
      'INSERT INTO lobot_proximas_config (especialista, ativo, updated_at) VALUES (?, ?, ?) ON CONFLICT (especialista) DO UPDATE SET ativo = excluded.ativo, updated_at = excluded.updated_at',
    )
    .run(grupo, ativo ? 1 : 0, new Date().toISOString());
  registrar(autor, `sugestões/${grupo}`, 'próximas perguntas', ativo ? 'ligadas' : 'desligadas');
}

/** Clique num chip, sempre no nome de quem está logado. */
export function registrarCliqueProxima(usuario: string, grupo: string, texto: string): void {
  const t = texto.replace(/\s+/g, ' ').trim().slice(0, MAX_CARACTERES);
  if (!t) return;
  banco()
    .prepare('INSERT INTO lobot_proximas_cliques (id, user_id, especialista, texto, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(randomUUID(), usuario.toLowerCase(), grupo, t, new Date().toISOString());
}

export interface ChipMaisClicado {
  especialista: string;
  texto: string;
  cliques: number;
  pessoas: number;
}

/** Chips mais clicados nos últimos N dias, por grupo (até 15 por grupo). */
export function maisClicados(dias = 30): ChipMaisClicado[] {
  const desde = new Date(Date.now() - dias * 86400000).toISOString();
  const linhas = banco()
    .prepare(
      `SELECT especialista, texto, COUNT(*) AS cliques, COUNT(DISTINCT user_id) AS pessoas
         FROM lobot_proximas_cliques WHERE created_at >= ?
        GROUP BY especialista, lower(texto)
        ORDER BY especialista, cliques DESC, pessoas DESC`,
    )
    .all(desde) as unknown as ChipMaisClicado[];
  const porGrupo = new Map<string, number>();
  return linhas.filter((l) => {
    const n = (porGrupo.get(l.especialista) ?? 0) + 1;
    porGrupo.set(l.especialista, n);
    return n <= 15;
  });
}
