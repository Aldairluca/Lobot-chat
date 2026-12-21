/**
 * Peças comuns do Ressuprimento: lojas, datas, meses, e os carregadores de dados (cada um lê um .sql de consultas/).
 * Regras em docs/spec-ressuprimento.md.
 */
import { z } from 'zod';
import { marcadores, type ContextoFerramenta } from '../../nucleo/ferramentas.js';
import { AcessoNegado } from '../../nucleo/perfis.js';

// ---------------------------------------------------------------------------------------
// Lojas
// ---------------------------------------------------------------------------------------

export interface Loja { emp: number; nome: string; local: number; clifor: number }

export const LOJAS: Loja[] = [
  { emp: 1, nome: 'Matriz', local: 1, clifor: 43788 },
  { emp: 2, nome: 'Manoa', local: 3, clifor: 71262 },
  { emp: 3, nome: 'CD', local: 4, clifor: 16532 },
  { emp: 4, nome: 'Terra Nova', local: 14, clifor: 27165 },
];
/**
 * Lojas do perfil. Perfil de uma loja só (gerente) vê só as transferências e pedidos que saem ou chegam nela e só
 * pede sugestão para ela; o estoque das outras lojas continua visível na situação do item (para saber onde pedir).
 */
export const lojaDoPerfil = (ctx: ContextoFerramenta, emp: number | null | undefined) => emp != null && ctx.perfil.lojas.includes(emp);
export const envolveLojaDoPerfil = (ctx: ContextoFerramenta, orig: number | null | undefined, dest: number | null | undefined) =>
  lojaDoPerfil(ctx, orig) || lojaDoPerfil(ctx, dest);
export function exigirLojaDoPerfil(ctx: ContextoFerramenta, emp: number): void {
  if (!lojaDoPerfil(ctx, emp)) {
    throw new AcessoNegado(`o perfil ${ctx.perfil.perfil} só vê a(s) loja(s) ${ctx.perfil.lojas.map(nomeLoja).join(', ')}`);
  }
}

export const CD = 3;
export const TERRA_NOVA = 4;

export function loja(emp: number): Loja {
  const l = LOJAS.find((x) => x.emp === emp);
  if (!l) throw new z.ZodError([{ code: 'custom', path: ['loja'], message: `loja inexistente: ${emp} (use 1 Matriz, 2 Manoa, 3 CD, 4 Terra Nova)`, input: emp }]);
  return l;
}
export const nomeLoja = (emp: number | null | undefined) => (emp ? (LOJAS.find((x) => x.emp === emp)?.nome ?? String(emp)) : '?');
export const rota = (orig: number | null | undefined, dest: number | null | undefined) => `${nomeLoja(orig)} → ${nomeLoja(dest)}`;

export const parametroLoja = z.number().int().min(1).max(4);
export const produtosParam = z.array(z.number().int().positive()).min(1).max(50);

// ---------------------------------------------------------------------------------------
// Datas
// ---------------------------------------------------------------------------------------

/** Data local de hoje (AAAA-MM-DD). */
export function hoje(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const ms = (s: string) => Date.parse(`${s.slice(0, 10)}T00:00:00Z`);
export const somarDias = (s: string, n: number) => new Date(ms(s) + n * 86_400_000).toISOString().slice(0, 10);
/** Dias de a até b (b - a). */
export const dias = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86_400_000);
export const txtData = (v: unknown) => (v ? String(v).slice(0, 10) : null);
export const br = (s: string | null | undefined) => (s ? s.slice(0, 10).split('-').reverse().join('/') : '');
export const brCurto = (s: string | null | undefined) => (s ? br(s).slice(0, 5) : '');

const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export interface Mes { k: number; ini: string; fim: string; rotulo: string; dias: number; diasNoMes: number }

/** M0 = mês atual até hoje; M1..M6 = os 6 meses fechados anteriores. */
export function meses(ref = hoje()): Mes[] {
  const [a, m] = ref.split('-').map(Number);
  const r: Mes[] = [];
  for (let k = 0; k <= 6; k++) {
    const d = new Date(Date.UTC(a, m - 1 - k, 1));
    const ini = d.toISOString().slice(0, 10);
    const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    const fim = k === 0 ? ref : ultimo;
    r.push({
      k, ini, fim, rotulo: `${NOMES_MES[d.getUTCMonth()]}/${String(d.getUTCFullYear()).slice(2)}`,
      dias: dias(ini, fim) + 1, diasNoMes: dias(ini, ultimo) + 1,
    });
  }
  return r;
}

// ---------------------------------------------------------------------------------------
// Números
// ---------------------------------------------------------------------------------------

export const num = (v: unknown) => (v === null || v === undefined || v === '' ? 0 : Number(v));
export const numOuNulo = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number(v));
export const arred = (n: number, casas = 1) => Math.round((n + Number.EPSILON) * 10 ** casas) / 10 ** casas;
const fmt = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
export const f1 = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : fmt.format(arred(n)));

// ---------------------------------------------------------------------------------------
// Execução em lotes (listas IN grandes)
// ---------------------------------------------------------------------------------------

const LOTE = 400;

export async function emLotes<T>(ids: number[], fn: (lote: number[]) => Promise<T[]>): Promise<T[]> {
  const unicos = [...new Set(ids)];
  const r: T[] = [];
  for (let i = 0; i < unicos.length; i += LOTE) r.push(...(await fn(unicos.slice(i, i + LOTE))));
  return r;
}

const filtro = (coluna: string, ids?: number[]) => (ids?.length ? `AND ${coluna} IN (${marcadores(ids.length)})` : '');

// ---------------------------------------------------------------------------------------
// Carregadores
// ---------------------------------------------------------------------------------------

export type Etapa = 'a' | 'b' | 'c' | 'd' | 'e' | 'x';
export const NOME_ETAPA: Record<Etapa, string> = {
  a: 'a) aberto', b: 'b) em separação', c: 'c) transferido (aguardando entrada)', d: 'd) recebido', e: 'e) cancelado', x: 'nota cancelada',
};

export interface ItemTransferencia {
  orig: number; dest: number | null; empCab: number | null; ponto: number | null; tipo: 'R' | 'C';
  pedido: number; seq: number; prod: number; qtd: number; etapa: Etapa; sitconf: string | null;
  dtPedido: string; dtPrecarga: string | null; numnota: number | null; dtNota: string | null; dtReceb: string | null;
  rg: number | null;
}

/** Itens de pedidos de transferência desde `desde`; `abertos` = só etapas a, b, c. */
export async function carregarTransferencias(
  ctx: ContextoFerramenta, desde: string, opcoes: { produtos?: number[]; abertos?: boolean } = {},
): Promise<ItemTransferencia[]> {
  const um = async (lote?: number[]) => {
    const sql = ctx.sql('transferencias_itens', {
      FILTRO_PRODUTO: filtro('OP.IDSUBPRODUTO', lote),
      FILTRO_ETAPA: opcoes.abertos ? "WHERE F.ETAPA IN ('a', 'b', 'c')" : '',
    });
    const r = await ctx.consultarDados(sql, [desde, ...(lote ?? [])]);
    return r.linhas.map((l): ItemTransferencia => ({
      orig: num(l.ORIG), dest: numOuNulo(l.DEST), empCab: numOuNulo(l.EMP_CAB), ponto: numOuNulo(l.PONTO),
      tipo: String(l.TIPO) === 'C' ? 'C' : 'R', pedido: num(l.IDORCAMENTO), seq: num(l.NUMSEQUENCIA), prod: num(l.PROD),
      qtd: num(l.QTD), etapa: String(l.ETAPA) as Etapa, sitconf: l.SITCONF ? String(l.SITCONF).trim() : null,
      dtPedido: txtData(l.DT_PEDIDO)!, dtPrecarga: txtData(l.DT_PRECARGA), numnota: numOuNulo(l.NUMNOTA),
      dtNota: txtData(l.DT_NOTA), dtReceb: txtData(l.DT_RECEB), rg: numOuNulo(l.RG),
    }));
  };
  return opcoes.produtos?.length ? emLotes(opcoes.produtos, um) : um();
}

export interface RgPendente { dest: number; orig: number; rg: number; dtPedido: string; prod: number; qtd: number }

export async function carregarRgPendentes(ctx: ContextoFerramenta, desde: string, produtos?: number[]): Promise<RgPendente[]> {
  const um = async (lote?: number[]) => {
    const r = await ctx.consultarDados(ctx.sql('rg_pendentes', { FILTRO_PRODUTO: filtro('I.IDSUBPRODUTO', lote) }), [desde, ...(lote ?? [])]);
    return r.linhas.map((l) => ({
      dest: num(l.DEST), orig: num(l.ORIG), rg: num(l.RG), dtPedido: txtData(l.DT_PEDIDO)!, prod: num(l.PROD), qtd: num(l.QTD),
    }));
  };
  return produtos?.length ? emLotes(produtos, um) : um();
}

export interface Saldo { saldo: number; reservado: number; disponivel: number }

/** Saldo/reservado/disponível de uma loja (local vendável), por produto. */
export async function carregarSaldo(ctx: ContextoFerramenta, emp: number, produtos?: number[]): Promise<Map<number, Saldo>> {
  const l = loja(emp);
  const um = async (lote?: number[]) => {
    const r = await ctx.consultarDados(ctx.sql('saldo_loja', { FILTRO_PRODUTO: filtro('T.IDSUBPRODUTO', lote) }), [l.emp, l.local, ...(lote ?? [])]);
    return r.linhas;
  };
  const linhas = produtos?.length ? await emLotes(produtos, um) : await um();
  return new Map(linhas.map((x) => [num(x.PROD), { saldo: num(x.SALDO), reservado: num(x.RESERVADO), disponivel: num(x.DISPONIVEL) }]));
}

/** Venda líquida por mês (índice k = Mk), por loja -> produto. */
export type VendaMes = Map<number, Map<number, number[]>>;

export async function carregarVendaMes(ctx: ContextoFerramenta, ms: Mes[], emps: number[], produtos?: number[]): Promise<VendaMes> {
  const colunas = ms.map((m) => `SUM(CASE WHEN E.DTMOVIMENTO BETWEEN ? AND ? THEN (CASE WHEN O.TIPOMOVIMENTO = 'V' THEN E.QTDPRODUTO ELSE -E.QTDPRODUTO END) ELSE 0 END) AS M${m.k}`).join(',\n       ');
  const params = ms.flatMap((m) => [m.ini, m.fim]);
  const ini = ms[ms.length - 1].ini;
  const fim = ms[0].fim;
  const um = async (lote?: number[]) => {
    const sql = ctx.sql('venda_mes', { MESES: colunas, EMPRESAS: marcadores(emps.length), FILTRO_PRODUTO: filtro('E.IDSUBPRODUTO', lote) });
    const r = await ctx.consultarDados(sql, [...params, ini, fim, ...emps, ...(lote ?? [])]);
    return r.linhas;
  };
  const linhas = produtos?.length ? await emLotes(produtos, um) : await um();
  const v: VendaMes = new Map();
  for (const x of linhas) {
    const emp = num(x.EMP);
    if (!v.has(emp)) v.set(emp, new Map());
    v.get(emp)!.set(num(x.PROD), ms.map((m) => num(x[`M${m.k}`])));
  }
  return v;
}

export interface Ruptura { antes: boolean; primeiroMov: string | null; maiorSaldo: number; diasSem: number[] }

/** Dias sem estoque por mês numa loja, e desde quando a loja tem o item. */
export async function carregarRuptura(ctx: ContextoFerramenta, ms: Mes[], emp: number, produtos: number[]): Promise<Map<number, Ruptura>> {
  const l = loja(emp);
  const valores = ms.map((m) => `(${m.k}, CAST(? AS DATE), CAST(? AS DATE))`).join(', ');
  const rupturas = ms.map((m) => `SUM(CASE WHEN M.K = ${m.k} AND I.SALDO <= 0 THEN DAYS(CASE WHEN I.DT_FIM < M.FIM THEN I.DT_FIM ELSE M.FIM END) - DAYS(CASE WHEN I.DT_INI > M.INI THEN I.DT_INI ELSE M.INI END) + 1 ELSE 0 END) AS R${m.k}`).join(',\n       ');
  const ini = ms[ms.length - 1].ini;
  const fim = ms[0].fim;
  const linhas = await emLotes(produtos, async (lote) => {
    const f = filtro('S.IDSUBPRODUTO', lote);
    const sql = ctx.sql('ruptura_mes', { MESES_VALUES: `VALUES ${valores}`, RUPTURAS: rupturas, FILTRO_PRODUTO: f });
    const params = [...ms.flatMap((m) => [m.ini, m.fim]), l.emp, l.local, ini, fim, ...lote, ini, l.emp, l.local, ini, ...lote, fim];
    return (await ctx.consultarDados(sql, params)).linhas;
  });
  return new Map(linhas.map((x) => [num(x.PROD), {
    antes: num(x.ANTES) === 1, primeiroMov: txtData(x.PRIMEIRO_MOV), maiorSaldo: num(x.MAIOR_SALDO), diasSem: ms.map((m) => num(x[`R${m.k}`])),
  }]));
}

export interface PedidoCompra {
  emp: number; fornecedor: number; nomeFornecedor: string; pedido: number; emissao: string; diasEntrega: number;
  dtEntrega: string | null; prod: number; pedida: number; recebida: number; saldo: number; unPorEmb: number | null;
}

export async function carregarPedidosCompra(ctx: ContextoFerramenta, emps: number[], produtos?: number[]): Promise<PedidoCompra[]> {
  const desde = somarDias(hoje(), -365);
  const um = async (lote?: number[]) => {
    const sql = ctx.sql('pedidos_compra', { EMPRESAS: marcadores(emps.length), FILTRO_PRODUTO: filtro('I.IDSUBPRODUTO', lote) });
    return (await ctx.consultarDados(sql, [desde, ...emps, ...(lote ?? [])])).linhas;
  };
  const linhas = produtos?.length ? await emLotes(produtos, um) : await um();
  return linhas.map((l) => ({
    emp: num(l.EMP), fornecedor: num(l.FORNECEDOR), nomeFornecedor: String(l.NOME_FORNECEDOR ?? '').trim(), pedido: num(l.PEDIDO),
    emissao: txtData(l.EMISSAO)!, diasEntrega: num(l.DIASENTREGA), dtEntrega: txtData(l.DTENTREGA), prod: num(l.PROD),
    pedida: num(l.PEDIDA), recebida: num(l.RECEBIDA), saldo: num(l.SALDO),
    unPorEmb: l.UN_POR_EMB === null || l.UN_POR_EMB === undefined ? null : arred(Number(l.UN_POR_EMB), 2),
  }));
}

/** Mediana real (dias) emissão -> primeira entrada, por fornecedor, últimos 12 meses. */
export async function carregarPrazoFornecedor(ctx: ContextoFerramenta): Promise<Map<number, number>> {
  const h = hoje();
  const r = await ctx.consultarDados(ctx.sql('prazo_fornecedor'), [somarDias(h, -365), h]);
  return new Map(r.linhas.map((l) => [num(l.FORNECEDOR), num(l.MEDIANA_DIAS)]));
}

export interface PrazoRota { pedidoAteEntrada: number; pedidoAteNota: number; notaAteEntrada: number; amostra: number }

/** Mediana real por rota "orig-dest", últimos 180 dias. */
export async function carregarPrazoRota(ctx: ContextoFerramenta): Promise<Map<string, PrazoRota>> {
  const h = hoje();
  const r = await ctx.consultarDados(ctx.sql('prazo_rota'), [somarDias(h, -180), h]);
  return new Map(r.linhas.map((l) => [`${num(l.ORIG)}-${num(l.DEST)}`, {
    pedidoAteEntrada: num(l.PEDIDO_ATE_ENTRADA), pedidoAteNota: num(l.PEDIDO_ATE_NOTA),
    notaAteEntrada: num(l.NOTA_ATE_ENTRADA), amostra: num(l.RECEBIDAS),
  }]));
}

export interface Produto {
  prod: number; nome: string; inativo: boolean; dtCadastro: string | null; grupo: string;
  granel: boolean; piso: boolean; unPorEmb: number | null;
}

export async function carregarProdutos(ctx: ContextoFerramenta, produtos: number[]): Promise<Map<number, Produto>> {
  const linhas = await emLotes(produtos, async (lote) =>
    (await ctx.consultarDados(ctx.sql('produtos', { PRODUTOS: marcadores(lote.length) }), lote)).linhas);
  return new Map(linhas.map((l) => [num(l.PROD), {
    prod: num(l.PROD), nome: String(l.NOME ?? '').trim(), inativo: String(l.INATIVO) === 'T', dtCadastro: txtData(l.DTCADASTRO),
    grupo: String(l.GRUPO ?? '').trim(), granel: num(l.GRANEL) === 1, piso: num(l.PISO) === 1,
    unPorEmb: l.UN_POR_EMB === null || l.UN_POR_EMB === undefined ? null : arred(Number(l.UN_POR_EMB), 2),
  }]));
}

export interface Promocao { prod: number; emp: number; descricao: string; inicio: string; fim: string }

export async function carregarPromocoes(ctx: ContextoFerramenta, ms: Mes[], emps: number[], produtos: number[]): Promise<Promocao[]> {
  const ini = ms[ms.length - 1].ini;
  const fim = ms[0].fim;
  return emLotes(produtos, async (lote) => {
    const sql = ctx.sql('promocoes', { PRODUTOS: marcadores(lote.length), EMPRESAS: marcadores(emps.length) });
    const r = await ctx.consultarDados(sql, [ini, fim, ...lote, ...emps]);
    return r.linhas.map((l) => ({
      prod: num(l.PROD), emp: num(l.EMP), descricao: String(l.DESCRICAO ?? '').trim(), inicio: txtData(l.INICIO)!, fim: txtData(l.FIM)!,
    }));
  });
}

export async function carregarItensNovos(ctx: ContextoFerramenta, diasCadastro: number): Promise<number[]> {
  const h = hoje();
  const r = await ctx.consultarDados(ctx.sql('itens_novos'), [somarDias(h, -diasCadastro), somarDias(h, -diasCadastro), h]);
  return r.linhas.map((l) => num(l.PROD));
}

export async function carregarInativosComEstoque(ctx: ContextoFerramenta, emp: number): Promise<Record<string, unknown>[]> {
  const l = loja(emp);
  const r = await ctx.consultarDados(ctx.sql('inativos_estoque'), [l.emp, l.local]);
  return r.linhas.map((x) => ({
    prod: num(x.PROD), nome: String(x.NOME ?? '').trim(), saldo: num(x.SALDO),
    ultimaVenda: txtData(x.ULTIMA_VENDA), inativado: txtData(x.DT_INATIVADO), situacao: String(x.SITUACAO ?? ''),
  }));
}

/** Custo gerencial atual por "produto-empresa". */
export async function carregarCustoGerencial(ctx: ContextoFerramenta, produtos: number[], emps: number[]): Promise<Map<string, number>> {
  if (!produtos.length) return new Map();
  const linhas = await emLotes(produtos, async (lote) => {
    const sql = ctx.sql('custo_gerencial', { PRODUTOS: marcadores(lote.length), EMPRESAS: marcadores(emps.length) });
    return (await ctx.consultarDados(sql, [...lote, ...emps])).linhas;
  });
  return new Map(linhas.map((l) => [`${num(l.PROD)}-${num(l.EMP)}`, num(l.CUSTO)]));
}
