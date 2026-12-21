/**
 * Tour guiado: qual versão do tour cada pessoa já viu (lobot_tour, no SQLite do servidor, por e-mail).
 * Fica no servidor e não no navegador, então quem já viu não vê de novo em outro computador.
 * As regras de acesso ficam nas rotas: cada pessoa grava só a própria linha; só o admin reseta a de outra pessoa.
 */
import 'server-only';
import { banco } from './banco';
import { TOUR_VERSAO } from './tour';

export interface EstadoTour {
  tour_versao_vista: number | null;
  tour_visto_em: string | null;
}

export function estadoTour(usuario: string): EstadoTour {
  const l = banco().prepare('SELECT tour_versao_vista, tour_visto_em FROM lobot_tour WHERE usuario = ?').get(usuario.toLowerCase()) as unknown as
    | EstadoTour
    | undefined;
  return l ?? { tour_versao_vista: null, tour_visto_em: null };
}

/** Mostra o tour se a pessoa nunca viu ou viu uma versão mais antiga que a atual. */
export function deveMostrarTour(usuario: string): boolean {
  const v = estadoTour(usuario).tour_versao_vista;
  return v === null || v < TOUR_VERSAO;
}

/** Concluiu ou pulou: grava a versão atual. */
export function marcarTourVisto(usuario: string): void {
  banco()
    .prepare(
      'INSERT INTO lobot_tour (usuario, tour_versao_vista, tour_visto_em) VALUES (?, ?, ?) ON CONFLICT (usuario) DO UPDATE SET tour_versao_vista = excluded.tour_versao_vista, tour_visto_em = excluded.tour_visto_em',
    )
    .run(usuario.toLowerCase(), TOUR_VERSAO, new Date().toISOString());
}

/** Admin: zera os campos, e a pessoa vê o tour de novo no próximo acesso. */
export function resetarTour(usuario: string): void {
  banco().prepare('UPDATE lobot_tour SET tour_versao_vista = NULL, tour_visto_em = NULL WHERE usuario = ?').run(usuario.toLowerCase());
}
