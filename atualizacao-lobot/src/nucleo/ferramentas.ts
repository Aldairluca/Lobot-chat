/**
 * Contrato das ferramentas e a execução comum: perfil, SQL de arquivo, log, limites,
 * formatação da resposta e tradução de erros. As ferramentas não sabem qual transporte
 * (stdio ou http) está em uso.
 */
import { z } from 'zod';
import type { ConexaoDb2, ResultadoConsulta } from './conexao-db2.js';
import type { Dicionario } from './dicionario.js';
import type { ColunaPlanilha } from './exportar.js';
import { SqlRecusado } from './guarda-sql.js';
import type { LogConsultas } from './log.js';
import { AcessoNegado, exigirFerramenta, type Perfil } from './perfis.js';
import { lerSql } from './sql-arquivo.js';

export type Coluna = ColunaPlanilha;

export interface TabelaResultado {
  nome: string;
  colunas: Coluna[];
  linhas: Record<string, unknown>[];
  /** Havia mais linhas que o limite. */
  cortado?: boolean;
}

export interface ResultadoFerramenta {
  titulo: string;
  notas?: string[];
  tabelas: TabelaResultado[];
}

export interface DefinicaoModulo {
  nome: string;
  titulo: string;
  descricao: string;
  /** Pasta com dicionario.yaml e consultas/*.sql. */
  pasta: string;
  ferramentas: Ferramenta[];
}

export interface ContextoFerramenta {
  modulo: DefinicaoModulo;
  perfil: Perfil;
  dicionario: Dicionario;
  /** Executa um SELECT (com guarda, restrições, limite, timeout e log). */
  consultar(sql: string, parametros?: unknown[]): Promise<ResultadoConsulta>;
  /**
   * Executa um SELECT de dados INTERMEDIÁRIOS (que a ferramenta agrega antes de responder), com o teto de exportação
   * em vez do teto de resposta. Mesma guarda, timeout e log. Se passar do teto, dá erro (nunca corta em silêncio).
   */
  consultarDados(sql: string, parametros?: unknown[]): Promise<ResultadoConsulta>;
  /** Lê consultas/<nome>.sql e troca os {{TRECHOS}} (sempre fragmentos fixos do código, nunca texto do usuário). */
  sql(nome: string, trechos?: Record<string, string>): string;
  /** Teto de linhas desta execução (maior quando é exportação). */
  maxLinhas: number;
  exportacao: boolean;
}

export interface Ferramenta<S extends z.ZodRawShape = z.ZodRawShape> {
  nome: string;
  titulo: string;
  descricao: string;
  parametros: S;
  /** Pode ser repetida pela ferramenta exportar com teto de exportação. */
  exportavel: boolean;
  /**
   * A ferramenta filtra sozinha pelo perfil.vendedor (ou não mostra nada de vendedor nenhum).
   * Sem isso, perfis de vendedor não podem usá-la.
   */
  escopoVendedor?: boolean;
  /** A ferramenta não mostra custo/lucro/margem, ou esconde quando perfil.ver_margem = false. */
  respeitaMargem?: boolean;
  /** A ferramenta não mostra faturamento/valores vendidos, ou eles somem quando perfil.ver_faturamento = false. */
  respeitaFaturamento?: boolean;
  /** Só para perfis sem nenhuma restrição (consulta livre). Para os outros, nem é registrada. */
  acessoTotal?: boolean;
  executar(args: z.infer<z.ZodObject<S>>, ctx: ContextoFerramenta): Promise<ResultadoFerramenta>;
}

/** Ajuda a tipar a definição de uma ferramenta a partir do shape dos parâmetros. */
export function definirFerramenta<S extends z.ZodRawShape>(f: Ferramenta<S>): Ferramenta {
  return f as unknown as Ferramenta;
}

export interface Ambiente {
  modulo: DefinicaoModulo;
  dicionario: Dicionario;
  perfil: Perfil;
  conexao: ConexaoDb2;
  log: LogConsultas;
}

export { lerSql, lerSqlNucleo, marcadores } from './sql-arquivo.js';

// ---------------------------------------------------------------------------------------
// Execução
// ---------------------------------------------------------------------------------------

export interface Execucao {
  resultado: ResultadoFerramenta;
  sqls: string[];
  tabelas: string[];
  linhas: number;
  fonte: FonteConsulta;
}

/**
 * De onde veio o resultado e com qual recorte, montado da consulta que de fato rodou (nunca do texto da IA). O chat
 * mostra isso embaixo da resposta ("Fonte: CISS · período · lojas · consultado às…"). sqls só aparece para o admin.
 */
export interface FonteConsulta {
  ferramenta: string;
  modulo: string;
  titulo: string;
  /** Períodos usados, com datas absolutas AAAA-MM-DD; rotulo vazio = período único. */
  periodos: { rotulo: string; inicio: string; fim: string }[];
  /** Lojas efetivas (já com a restrição do perfil). */
  lojas: { id: number; nome: string }[];
  /** As lojas são todas as empresas do CISS. */
  todasAsLojas: boolean;
  /** Filtros que a IA passou de fato (os valores padrão ficam de fora). */
  filtros: { chave: string; valor: unknown }[];
  registros: number;
  cortado: boolean;
  /** Horário da consulta (ISO). A leitura é direta no DB2, sem cópia: é o horário dos dados. */
  consultadoEm: string;
  /** Horário da última carga, se um dia a leitura vier de réplica/cópia; null = tempo real. */
  dadosDe: string | null;
  sqls: { sql: string; parametros: unknown[] }[];
}

/** Parâmetros que escolhem a loja do recorte. */
const CHAVES_LOJA = new Set(['empresas', 'empresa', 'loja', 'lojas']);
/** Parâmetros de loja com papel (destino/origem): viram filtro com o nome da loja. */
const CHAVES_LOJA_PAPEL = new Set(['loja_destino', 'origens', 'origem', 'loja_origem']);
/** Parâmetros de apresentação (não mudam o recorte dos dados). */
const CHAVES_APRESENTACAO = new Set(['limite', 'ordenar_por', 'ordem', 'agrupar_por', 'separar_por_empresa', 'nivel', 'sql', 'parametros', 'objetivo']);

const numeros = (v: unknown): number[] =>
  (Array.isArray(v) ? v : [v]).filter((x): x is number => typeof x === 'number' && Number.isInteger(x));

export function montarFonte(
  ferramenta: Ferramenta,
  titulo: string,
  argsBrutos: unknown,
  args: Record<string, unknown>,
  amb: Ambiente,
  extra: { registros: number; cortado: boolean; sqls: FonteConsulta['sqls'] },
): FonteConsulta {
  const passados = new Set(argsBrutos && typeof argsBrutos === 'object' ? Object.keys(argsBrutos as object) : []);
  const periodos: FonteConsulta['periodos'] = [];
  const usadas = new Set<string>();
  for (const [k, v] of Object.entries(args)) {
    if (!k.endsWith('inicio') || typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) continue;
    const prefixo = k.slice(0, -'inicio'.length);
    const fim = args[`${prefixo}fim`];
    if (typeof fim !== 'string') continue;
    usadas.add(k).add(`${prefixo}fim`);
    const rotulo = prefixo.replace(/_$/, '').replace(/^data$/, '').replace(/_/g, ' ');
    periodos.push({ rotulo: rotulo ? rotulo[0].toUpperCase() + rotulo.slice(1) : '', inicio: v, fim });
  }
  // Lojas do recorte: as pedidas ou, sem pedido, as do perfil. Destino/origem vão como filtro, com o papel.
  const pedidas = [...CHAVES_LOJA].flatMap((k) => numeros(args[k]));
  const ids = [...new Set(pedidas.length ? pedidas : amb.perfil.lojas)].sort((a, b) => a - b);
  // O MCP já preenche os valores padrão antes de chegar aqui: filtro igual ao padrão não é escolha da IA.
  const padrao = (k: string): unknown => {
    const esquema = (ferramenta.parametros as Record<string, z.ZodTypeAny>)[k];
    const r = esquema?.safeParse(undefined);
    return r?.success ? r.data : undefined;
  };
  const todas = amb.dicionario.todasAsEmpresas();
  const filtros: FonteConsulta['filtros'] = [];
  for (const [k, v] of Object.entries(args)) {
    if (!passados.has(k) || usadas.has(k) || CHAVES_LOJA.has(k) || CHAVES_APRESENTACAO.has(k) || k.startsWith('mostrar_')) continue;
    if (v === undefined || v === null || (Array.isArray(v) && !v.length) || v === '') continue;
    const p = padrao(k);
    if (p !== undefined && JSON.stringify(p) === JSON.stringify(v)) continue;
    filtros.push({ chave: k, valor: CHAVES_LOJA_PAPEL.has(k) ? numeros(v).map((id) => amb.dicionario.nomeEmpresa(id)).join(', ') : v });
  }
  return {
    ferramenta: ferramenta.nome,
    modulo: amb.modulo.nome,
    titulo,
    periodos,
    lojas: ids.map((id) => ({ id, nome: amb.dicionario.nomeEmpresa(id) })),
    todasAsLojas: todas.length > 0 && todas.every((id) => ids.includes(id)),
    filtros,
    registros: extra.registros,
    cortado: extra.cortado,
    consultadoEm: new Date().toISOString(),
    dadosDe: null,
    sqls: extra.sqls,
  };
}

export async function executarFerramenta(
  ferramenta: Ferramenta,
  argsBrutos: unknown,
  amb: Ambiente,
  opcoes: { exportacao?: boolean; nomeNoLog?: string } = {},
): Promise<Execucao> {
  const inicio = Date.now();
  const sqls: string[] = [];
  const sqlsComParametros: FonteConsulta['sqls'] = [];
  const tabelas: string[] = [];
  const exportacao = !!opcoes.exportacao;
  const maxLinhas = exportacao ? amb.conexao.limites.maxLinhasExportacao : amb.conexao.limites.maxLinhas;
  let linhas = 0;
  const rodar = async (sql: string, parametros: unknown[], teto: number, acima: boolean) => {
    try {
      const r = await amb.conexao.consultar(sql, parametros, { maxLinhas: teto, permitirAcimaDoTeto: acima });
      sqls.push(r.sqlExecutado);
      sqlsComParametros.push({ sql: r.sqlExecutado, parametros });
      tabelas.push(...r.tabelas);
      return r;
    } catch (e) {
      sqls.push(sql.trim());
      throw e;
    }
  };
  try {
    exigirFerramenta(amb.perfil, ferramenta);
    const args = z.object(ferramenta.parametros).parse(argsBrutos ?? {});
    const ctx: ContextoFerramenta = {
      modulo: amb.modulo,
      perfil: amb.perfil,
      dicionario: amb.dicionario,
      maxLinhas,
      exportacao,
      sql: (nome, trechos) => lerSql(amb.modulo.pasta, nome, trechos),
      consultar: (sql, parametros = []) => rodar(sql, parametros, maxLinhas, exportacao),
      consultarDados: async (sql, parametros = []) => {
        const teto = amb.conexao.limites.maxLinhasExportacao;
        const r = await rodar(sql, parametros, teto, true);
        if (r.cortado) {
          throw new Error(`Os dados intermediários passaram de ${teto} linhas (LOBOT_MAX_LINHAS_EXPORTACAO). Filtre mais (loja, produtos).`);
        }
        return r;
      },
    };
    const bruto = await ferramenta.executar(args, ctx);
    const semMargem = amb.perfil.ver_margem ? bruto : esconderCustoMargem(bruto);
    const resultado = amb.perfil.ver_faturamento ? semMargem : esconderValores(semMargem);
    linhas = resultado.tabelas.reduce((s, t) => s + t.linhas.length, 0);
    amb.log.registrar({
      usuario: amb.perfil.usuario, modulo: amb.modulo.nome, ferramenta: opcoes.nomeNoLog ?? ferramenta.nome,
      parametros: args, sqlExecutado: sqls, tabelas, linhasRetornadas: linhas, duracaoMs: Date.now() - inicio,
    });
    const fonte = montarFonte(ferramenta, resultado.titulo, argsBrutos, args as Record<string, unknown>, amb, {
      registros: linhas,
      cortado: resultado.tabelas.some((t) => t.cortado),
      sqls: sqlsComParametros,
    });
    return { resultado, sqls, tabelas, linhas, fonte };
  } catch (e) {
    amb.log.registrar({
      usuario: amb.perfil.usuario, modulo: amb.modulo.nome, ferramenta: opcoes.nomeNoLog ?? ferramenta.nome,
      parametros: argsBrutos, sqlExecutado: sqls, tabelas, linhasRetornadas: linhas, duracaoMs: Date.now() - inicio,
      erro: e instanceof Error ? e.message : String(e),
    });
    throw e;
  }
}

/** Colunas cujo nome ou título fala de custo, lucro ou margem. */
const COLUNA_CUSTO_MARGEM = /custo|lucr|margem/i;

/**
 * Rede de segurança para perfis com ver_margem = false: remove de todas as tabelas as colunas de custo, lucro e
 * margem (pelo nome ou pelo título), e os valores correspondentes das linhas.
 */
export function esconderCustoMargem(r: ResultadoFerramenta): ResultadoFerramenta {
  return {
    ...r,
    tabelas: r.tabelas.map((t) => {
      const fora = new Set(t.colunas.filter((c) => COLUNA_CUSTO_MARGEM.test(c.chave) || COLUNA_CUSTO_MARGEM.test(c.titulo)).map((c) => c.chave));
      if (!fora.size) return t;
      return {
        ...t,
        colunas: t.colunas.filter((c) => !fora.has(c.chave)),
        linhas: t.linhas.map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => !fora.has(k)))),
      };
    }),
  };
}

/** Colunas de valor em R$ de venda/transferência e de faturamento (pelo nome ou pelo título). */
const COLUNA_VALOR = /valor|fatur|receita|ticket|venda_(bruta|liquida)|devolu/i;
/** Única coluna em R$ que fica para perfil sem faturamento: preço de tabela (e promoção) do produto. */
const COLUNA_PRECO = /pre[çc]o|promo/i;
/** Notas de período/lojas: mantidas mesmo sem faturamento. */
const NOTA_PERIODO = /^(Período|Referência|Histórico|Empresas|Somente|Lojas)/;
/** Notas que falam de valores em R$, faturamento ou margem. */
const NOTA_VALOR = /R\$|\bvalor|bruta|l[ií]quida|lucr|margem|ticket|fatur/i;

function ehColunaDeValor(c: Coluna): boolean {
  if (COLUNA_VALOR.test(c.chave) || COLUNA_VALOR.test(c.titulo)) return true;
  return c.tipo === 'moeda' && !COLUNA_PRECO.test(c.chave) && !COLUNA_PRECO.test(c.titulo);
}

/**
 * Rede de segurança para perfis com ver_faturamento = false: remove de todas as tabelas as colunas de valor/faturamento
 * e qualquer coluna em R$ que não seja preço de tabela (e os valores das linhas), e as notas que falam desses valores.
 * Ficam as quantidades (vendas, peças, pedidos, entregas, estoque).
 */
export function esconderValores(r: ResultadoFerramenta): ResultadoFerramenta {
  return {
    ...r,
    // Notas de período e de lojas ficam sempre (a resposta precisa das datas), mesmo citando "valor".
    notas: r.notas?.filter((n) => NOTA_PERIODO.test(n) || !NOTA_VALOR.test(n)),
    tabelas: r.tabelas.map((t) => {
      const fora = new Set(t.colunas.filter(ehColunaDeValor).map((c) => c.chave));
      if (!fora.size) return t;
      return {
        ...t,
        colunas: t.colunas.filter((c) => !fora.has(c.chave)),
        linhas: t.linhas.map((l) => Object.fromEntries(Object.entries(l).filter(([k]) => !fora.has(k)))),
      };
    }),
  };
}

// ---------------------------------------------------------------------------------------
// Formatação e erros
// ---------------------------------------------------------------------------------------

const fmtDecimal = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtInteiro = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });

function formatarValor(v: unknown, tipo: Coluna['tipo']): string {
  if (v === null || v === undefined || v === '') return '';
  switch (tipo) {
    case 'moeda':
    case 'decimal': {
      const n = Number(v);
      return Number.isFinite(n) ? fmtDecimal.format(n) : String(v);
    }
    case 'percentual': {
      const n = Number(v);
      return Number.isFinite(n) ? `${fmtDecimal.format(n)}%` : String(v);
    }
    case 'inteiro': {
      const n = Number(v);
      return Number.isFinite(n) ? fmtInteiro.format(n) : String(v);
    }
    case 'data':
      return String(v).slice(0, 10).split('-').reverse().join('/');
    default:
      return String(v).trim().replace(/\|/g, '/').replace(/\s+/g, ' ');
  }
}

export function formatarResultado(r: ResultadoFerramenta, maxLinhas: number): string {
  const partes = [`## ${r.titulo}`];
  if (r.notas?.length) partes.push(r.notas.map((n) => `- ${n}`).join('\n'));
  for (const t of r.tabelas) {
    const cab = `### ${t.nome} (${t.linhas.length} linha${t.linhas.length === 1 ? '' : 's'})`;
    if (!t.linhas.length) {
      partes.push(`${cab}\nNenhum resultado.`);
      continue;
    }
    const linhas = [
      `| ${t.colunas.map((c) => c.titulo).join(' | ')} |`,
      `|${t.colunas.map((c) => (c.tipo && c.tipo !== 'texto' && c.tipo !== 'data' ? '---:' : '---')).join('|')}|`,
      ...t.linhas.map((l) => `| ${t.colunas.map((c) => formatarValor(l[c.chave], c.tipo)).join(' | ')} |`),
    ];
    partes.push(`${cab}\n${linhas.join('\n')}`);
    if (t.cortado) {
      partes.push(`⚠️ Há mais linhas além das ${t.linhas.length} mostradas. Aumente o parâmetro limite (até ${maxLinhas}) `
        + 'ou use a ferramenta exportar com os mesmos parâmetros para o resultado completo em .xlsx.');
    }
  }
  return partes.join('\n\n');
}

/** Mensagem de erro em português, sem expor detalhes internos desnecessários. */
export function mensagemDeErro(e: unknown, dicionario?: Dicionario): string {
  if (e instanceof z.ZodError) {
    return 'Parâmetros inválidos: ' + e.issues.map((i) => `${i.path.join('.') || 'parâmetros'}: ${i.message}`).join('; ');
  }
  if (e instanceof SqlRecusado || e instanceof AcessoNegado) return e.message;
  const msg = e instanceof Error ? e.message : String(e);
  if (/SQL0952N|SQL0952|interrupt|cancel/i.test(msg)) {
    return 'A consulta passou do tempo limite e foi cancelada para não pesar no CISS. Reduza o período ou filtre mais.';
  }
  if (/SQL30081N|SQL1336N|SQL30082N|communication|Connection/i.test(msg)) {
    return `Sem conexão com o CISS (DB2). Confira a rede ou a VPN da empresa. Detalhe: ${msg.split('\n')[0]}`;
  }
  if (/SQL0206N/.test(msg) && dicionario) {
    const coluna = /SQL0206N\s+"([^"]+)"/.exec(msg)?.[1];
    const restritas = dicionario.tabelas
      .filter((t) => t.colunas_permitidas?.length)
      .map((t) => t.colunas_bloqueadas?.length
        ? `${t.nomeCompleto} (bloqueadas: ${t.colunas_bloqueadas.join(', ')})`
        : t.colunas_permitidas!.length <= 12
          ? `${t.nomeCompleto} (só ${t.colunas_permitidas!.join(', ')})`
          : `${t.nomeCompleto} (só as colunas do dicionário)`)
      .join('; ');
    return `A coluna ${coluna ?? ''} não existe ou está bloqueada por conter dado pessoal. `
      + (restritas ? `Tabelas com colunas restritas: ${restritas}. ` : '')
      + 'Use descrever_tabela para ver as colunas liberadas.';
  }
  return msg.split('\n')[0];
}
