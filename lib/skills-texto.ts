/**
 * Skills: o formato, os limites e a montagem da mensagem que a skill envia ao chat (com o período e as lojas
 * escolhidos resolvidos em datas absolutas). Usado na tela e no servidor: sem 'server-only'.
 *
 * Nos passos, {período} e {lojas} são trocados pelo que a pessoa escolheu ao rodar.
 */

export const MAX_PASSOS = 8;
export const MAX_PASSO = 400;
export const MAX_NOME = 50;
export const MAX_DESCRICAO = 200;
export const MAX_SKILLS_POR_PESSOA = 50;

export const MARCA_PERIODO = '{período}';
export const MARCA_LOJAS = '{lojas}';

export interface DadosSkill {
  nome: string;
  descricao: string;
  passos: string[];
  usaPeriodo: boolean;
  usaLojas: boolean;
}

export interface Skill extends DadosSkill {
  id: string;
  dono: string;
  /** Grupo de especialista em que o admin publicou (aparece para todos dele), ou null. */
  publicadoPara: string | null;
  conversaOrigem: string | null;
  usos: number;
  criadaEm: string;
  atualizadaEm: string;
}

/** Normaliza e confere. Devolve o motivo da recusa, ou null. */
export function validarSkill(d: DadosSkill): string | null {
  if (!d.nome.trim()) return 'Dê um nome à skill.';
  if (d.nome.length > MAX_NOME) return `Nome com no máximo ${MAX_NOME} caracteres.`;
  if (d.descricao.length > MAX_DESCRICAO) return `Descrição com no máximo ${MAX_DESCRICAO} caracteres.`;
  if (!d.passos.length) return 'A skill precisa de pelo menos um passo.';
  if (d.passos.length > MAX_PASSOS) return `No máximo ${MAX_PASSOS} passos.`;
  if (d.passos.some((p) => p.length > MAX_PASSO)) return `Cada passo com no máximo ${MAX_PASSO} caracteres.`;
  return null;
}

export function limparSkill(d: Partial<DadosSkill>): DadosSkill {
  const passos = (Array.isArray(d.passos) ? d.passos : []).map((p) => String(p ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  return {
    nome: String(d.nome ?? '').replace(/\s+/g, ' ').trim(),
    descricao: String(d.descricao ?? '').replace(/\s+/g, ' ').trim(),
    passos,
    usaPeriodo: d.usaPeriodo === true || passos.some((p) => p.includes(MARCA_PERIODO)),
    usaLojas: d.usaLojas === true || passos.some((p) => p.includes(MARCA_LOJAS)),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Períodos (datas de Manaus)

export const PERIODOS = [
  { id: 'hoje', nome: 'Hoje' },
  { id: 'ontem', nome: 'Ontem' },
  { id: 'esta_semana', nome: 'Esta semana' },
  { id: 'semana_passada', nome: 'Semana passada' },
  { id: 'este_mes', nome: 'Este mês' },
  { id: 'mes_passado', nome: 'Mês passado' },
  { id: 'ultimos_30', nome: 'Últimos 30 dias' },
  { id: 'personalizado', nome: 'Escolher as datas' },
] as const;
export type IdPeriodo = (typeof PERIODOS)[number]['id'];

export interface Periodo {
  inicio: string;
  fim: string;
}

/** Hoje em Manaus, AAAA-MM-DD. */
export function hojeManaus(agora = new Date()): string {
  return agora.toLocaleDateString('en-CA', { timeZone: 'America/Manaus' });
}

const dia = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const somar = (s: string, dias: number) => iso(new Date(dia(s).getTime() + dias * 86_400_000));

/** Datas de um período pronto, a partir de hoje (semana de segunda a domingo). */
export function resolverPeriodo(id: Exclude<IdPeriodo, 'personalizado'>, hoje = hojeManaus()): Periodo {
  const d = dia(hoje);
  const segunda = somar(hoje, -((d.getUTCDay() + 6) % 7));
  const primeiro = `${hoje.slice(0, 8)}01`;
  switch (id) {
    case 'hoje':
      return { inicio: hoje, fim: hoje };
    case 'ontem':
      return { inicio: somar(hoje, -1), fim: somar(hoje, -1) };
    case 'esta_semana':
      return { inicio: segunda, fim: hoje };
    case 'semana_passada':
      return { inicio: somar(segunda, -7), fim: somar(segunda, -1) };
    case 'este_mes':
      return { inicio: primeiro, fim: hoje };
    case 'mes_passado': {
      const fim = somar(primeiro, -1);
      return { inicio: `${fim.slice(0, 8)}01`, fim };
    }
    case 'ultimos_30':
      return { inicio: somar(hoje, -29), fim: hoje };
  }
}

const dataBR = (s: string) => s.split('-').reverse().join('/');

export function textoDoPeriodo(p: Periodo): string {
  return p.inicio === p.fim ? `em ${dataBR(p.inicio)}` : `de ${dataBR(p.inicio)} a ${dataBR(p.fim)}`;
}

// ---------------------------------------------------------------------------------------------------------------
// Mensagem enviada ao chat

export interface EscolhaSkill {
  periodo?: Periodo;
  /** Nomes das lojas escolhidas; vazio/ausente = todas as lojas do perfil. */
  lojas?: string[];
}

function textoDasLojas(lojas?: string[]): string {
  if (!lojas?.length) return 'em todas as lojas';
  return lojas.length === 1 ? `na loja ${lojas[0]}` : `nas lojas ${lojas.slice(0, -1).join(', ')} e ${lojas[lojas.length - 1]}`;
}

/** A pergunta que a skill manda: o nome, o recorte e os passos numerados, com {período} e {lojas} trocados. */
export function mensagemDaSkill(s: Pick<DadosSkill, 'nome' | 'passos' | 'usaPeriodo' | 'usaLojas'>, e: EscolhaSkill): string {
  const periodo = s.usaPeriodo && e.periodo ? textoDoPeriodo(e.periodo) : null;
  const lojas = s.usaLojas ? textoDasLojas(e.lojas) : null;
  const recorte = [periodo && `período ${periodo.replace(/^(de|em) /, '')}`, lojas].filter(Boolean).join(', ');
  const passos = s.passos.map((p, i) => {
    let t = p;
    if (periodo) t = t.split(MARCA_PERIODO).join(periodo);
    if (lojas) t = t.split(MARCA_LOJAS).join(lojas);
    t = t.split(MARCA_PERIODO).join('').split(MARCA_LOJAS).join('').replace(/\s+/g, ' ').trim();
    return `${i + 1}. ${t}`;
  });
  return [`Skill "${s.nome}"${recorte ? ` (${recorte})` : ''}:`, ...passos].join('\n');
}
