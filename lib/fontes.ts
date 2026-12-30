/**
 * Linha de fonte embaixo das respostas com dados: "Fonte: CISS – Vendas · 01/12/2026 a 21/12/2026 · Todas as lojas ·
 * consultado às 14:03". Os dados vêm das consultas que o Lobot executou (campo _meta da ferramenta), nunca do texto
 * da IA. Aqui ficam os nomes amigáveis (ORIGENS, ROTULOS_FILTRO) e a montagem da linha e dos detalhes.
 *
 * Usado no servidor e na tela: sem 'server-only'.
 */

export interface Fonte {
  ferramenta: string;
  modulo: string;
  titulo: string;
  periodos: { rotulo: string; inicio: string; fim: string }[];
  lojas: { id: number; nome: string }[];
  todasAsLojas: boolean;
  filtros: { chave: string; valor: unknown }[];
  registros: number;
  cortado: boolean;
  consultadoEm: string;
  /** Horário da última carga, se a leitura vier de réplica/cópia; null = tempo real (direto no DB2). */
  dadosDe: string | null;
  /** SQL e parâmetros executados: só chegam ao navegador do admin (o servidor tira para os outros). */
  sqls?: { sql: string; parametros: unknown[] }[];
  /** Quantos SQL a mais rodaram além dos guardados (MAX_SQLS). */
  sqlsOmitidos?: number;
}

/** Nome amigável da origem de cada ferramenta do Lobot. Ferramenta nova sem nome aqui aparece como "CISS". */
export const ORIGENS: Record<string, string> = {
  faturamento_margem: 'CISS – Vendas',
  comparar_itens: 'CISS – Vendas',
  diagnostico_queda: 'CISS – Vendas',
  itens_que_pararam: 'CISS – Vendas',
  simular_retirada_mix: 'CISS – Vendas',
  performance_vendedores: 'CISS – Vendas por vendedor',
  desconto_vendedores: 'CISS – Descontos',
  clientes_parados: 'CISS – Clientes',
  entregas_periodo: 'CISS – Entregas',
  itens_entrega: 'CISS – Entregas',
  transferencias_cd: 'CISS – Transferências',
  pedidos_transferencia_abertos: 'CISS – Transferências',
  pedidos_compra_abertos: 'CISS – Pedidos de compra',
  sugestao_transferencia: 'CISS – Estoque e transferências',
  situacao_item: 'CISS – Estoque e transferências',
  estoque_preco: 'CISS – Estoque e preços',
  consulta_livre: 'CISS – Consulta livre',
};

/** Ferramentas que não trazem dados do negócio (não geram linha de fonte). */
export const SEM_FONTE = new Set(['descrever_tabela', 'exportar']);

/** Nome amigável dos filtros. Filtro sem nome aqui aparece com o nome do parâmetro ("dias_parado" → "Dias parado"). */
export const ROTULOS_FILTRO: Record<string, string> = {
  vendedores: 'Vendedor',
  cliente: 'Cliente',
  bairro: 'Bairro',
  secoes: 'Seção',
  grupos: 'Grupo',
  subgrupos: 'Subgrupo',
  marcas: 'Marca',
  produtos: 'Produto',
  busca: 'Busca',
  nome: 'Nome',
  valor_minimo: 'Valor mínimo',
  valor_minimo_referencia: 'Valor mínimo na referência',
  venda_minima: 'Venda mínima',
  compras_minimas: 'Compras mínimas',
  queda_minima_pct: 'Queda mínima (%)',
  loja_destino: 'Loja de destino',
  origens: 'Lojas de origem',
  origem: 'Loja de origem',
  dias_parado: 'Parado há (dias)',
  situacao: 'Situação',
  medir_por: 'Medido por',
  meses: 'Meses',
  pedidos: 'Pedidos',
  base: 'Base',
  rota: 'Rota',
  meses_historico: 'Meses de histórico',
  meses_minimos: 'Meses mínimos',
  dias_minimos: 'Dias mínimos',
  fator_intervalo: 'Fator de intervalo',
  meta_dias: 'Meta (dias de estoque)',
  minimo_exposicao: 'Mínimo de exposição',
  dias_excesso_origem: 'Excesso na origem (dias)',
  dias_minimos_origem: 'Mínimo na origem (dias)',
  folga_dias: 'Folga (dias)',
  terra_nova_cede: 'Terra Nova cede',
  incluir_granel_piso: 'Inclui granel/piso',
  incluir_pedido_cliente: 'Inclui pedido de cliente',
  desde_dias: 'Desde (dias)',
  empresa: 'Empresa',
  grupo: 'Grupo',
};

/** Rótulo dos períodos de comparação (vêm do nome do parâmetro: referencia_inicio → "Referencia"). */
const ROTULOS_PERIODO: Record<string, string> = { Referencia: 'Referência', Atual: 'Atual' };

/** Filtros que são valor em R$ ou quantidade (com separador de milhar); os outros números são códigos (13279). */
const FILTRO_QUANTIA = /valor|venda|compras|qtd|quantidade/;

/** SQL guardado por resposta (a sugestão de transferência roda dezenas): o resto só é contado. */
export const MAX_SQLS = 15;

const ehData = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

export function dataBR(iso: string): string {
  return iso.split('-').reverse().join('/');
}

export function horaManaus(iso: string): string {
  return new Date(iso).toLocaleTimeString('pt-BR', { timeZone: 'America/Manaus', hour: '2-digit', minute: '2-digit' });
}

function dataHoraManaus(iso: string): string {
  const d = new Date(iso);
  const dia = d.toLocaleDateString('pt-BR', { timeZone: 'America/Manaus', day: '2-digit', month: '2-digit' });
  return `${dia} às ${horaManaus(iso)}`;
}

export function origemDe(f: Fonte): string {
  return ORIGENS[f.ferramenta] ?? 'CISS';
}

export function textoPeriodo(p: Fonte['periodos'][number]): string {
  const datas = p.inicio === p.fim ? dataBR(p.inicio) : `${dataBR(p.inicio)} a ${dataBR(p.fim)}`;
  return p.rotulo ? `${ROTULOS_PERIODO[p.rotulo] ?? p.rotulo}: ${datas}` : datas;
}

export function textoLojas(f: Fonte): string {
  if (f.todasAsLojas || !f.lojas.length) return 'Todas as lojas';
  return f.lojas.map((l) => l.nome).join(', ');
}

export function rotuloFiltro(chave: string): string {
  const r = ROTULOS_FILTRO[chave];
  if (r) return r;
  const t = chave.replace(/_/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function valorFiltro(v: unknown, chave = ''): string {
  if (Array.isArray(v)) return v.map((x) => valorFiltro(x, chave)).join(', ');
  if (typeof v === 'boolean') return v ? 'sim' : 'não';
  if (typeof v === 'number') return FILTRO_QUANTIA.test(chave) ? v.toLocaleString('pt-BR') : String(v).replace('.', ',');
  if (typeof v === 'string') return ehData(v) ? dataBR(v) : v;
  if (v && typeof v === 'object') return JSON.stringify(v);
  return String(v ?? '');
}

export function textoFiltros(f: Fonte): string[] {
  return f.filtros.map((x) => `${rotuloFiltro(x.chave)}: ${valorFiltro(x.valor, x.chave)}`);
}

export function textoRegistros(f: Fonte): string {
  if (!f.registros) return '0 registros encontrados';
  return `${f.registros.toLocaleString('pt-BR')} registro${f.registros === 1 ? '' : 's'}${f.cortado ? ' (cortado no limite)' : ''}`;
}

/** Horário dos dados: tempo real = "consultado às HH:MM"; cópia = "dados de DD/MM às HH:MM". */
export function textoHorario(f: Fonte): string {
  return f.dadosDe ? `dados de ${dataHoraManaus(f.dadosDe)}` : `consultado às ${horaManaus(f.consultadoEm)}`;
}

/** Para o relatório (lido em outro dia): data e hora completas. */
export function textoDataHora(f: Fonte): string {
  const iso = f.dadosDe ?? f.consultadoEm;
  const d = new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Manaus' });
  return `${f.dadosDe ? 'dados de' : 'consultado em'} ${d} às ${horaManaus(iso)}`;
}

/** Uma consulta numa linha só, com tudo: origem, período, lojas, filtros, registros e horário (rodapé do relatório). */
export function textoCompleto(f: Fonte): string {
  return [origemDe(f), ...f.periodos.map(textoPeriodo), textoLojas(f), ...textoFiltros(f), textoRegistros(f), textoDataHora(f)].join(' · ');
}

/** Dados de cópia com mais de 24h: a tela mostra o horário em cor de alerta. */
export function dadosAntigos(f: Fonte, agora = Date.now()): boolean {
  return !!f.dadosDe && agora - new Date(f.dadosDe).getTime() > 24 * 60 * 60 * 1000;
}

/** Mesma origem e mesmo recorte: as consultas cabem numa linha só. */
function chaveRecorte(f: Fonte): string {
  return JSON.stringify([origemDe(f), f.periodos, textoLojas(f), textoFiltros(f), !!f.dadosDe]);
}

export interface LinhaFonte {
  /** Partes da linha, já em texto ("CISS – Vendas", "01/12/2026 a 21/12/2026", "Todas as lojas", "Vendedor: 13279"). */
  partes: string[];
  horario: string;
  alerta: boolean;
  /** Consultas com recortes diferentes: a linha resume e convida a ver os detalhes. */
  resumida: boolean;
}

export function montarLinha(fontes: Fonte[]): LinhaFonte | null {
  if (!fontes.length) return null;
  const ultima = fontes.reduce((a, b) => (a.consultadoEm > b.consultadoEm ? a : b));
  const maisAntiga = fontes.find((f) => f.dadosDe && dadosAntigos(f));
  const horario = textoHorario(maisAntiga ?? ultima);
  const alerta = fontes.some((f) => dadosAntigos(f));
  const iguais = fontes.every((f) => chaveRecorte(f) === chaveRecorte(fontes[0]));
  if (!iguais) return { partes: ['CISS', `${fontes.length} consultas`], horario, alerta, resumida: true };
  const f = fontes[0];
  return { partes: [origemDe(f), ...f.periodos.map(textoPeriodo), textoLojas(f), ...textoFiltros(f)], horario, alerta, resumida: false };
}

/** Linha que vai junto do resultado para a IA: o recorte que de fato foi consultado. */
export function recorteParaModelo(f: Fonte): string {
  const partes = [
    f.periodos.length ? `período ${f.periodos.map(textoPeriodo).join(' e ')}` : 'sem período (posição atual)',
    `lojas: ${textoLojas(f)}`,
    ...textoFiltros(f),
    textoRegistros(f),
  ];
  return `[Recorte consultado: ${partes.join('; ')}. Cite esse período e esse recorte ao dar números.]`;
}

/** Tira SQL e parâmetros (para quem não é admin). */
export function semSql(fontes: Fonte[] | undefined): Fonte[] | undefined {
  return fontes?.map(({ sqls: _sqls, sqlsOmitidos: _omitidos, ...f }) => f);
}

/** Aceita só o formato esperado (o _meta vem de outro processo). */
export function lerFonte(v: unknown): Fonte | null {
  if (!v || typeof v !== 'object') return null;
  const f = v as Partial<Fonte>;
  if (typeof f.ferramenta !== 'string' || typeof f.consultadoEm !== 'string' || !Array.isArray(f.periodos) || !Array.isArray(f.lojas)) return null;
  const sqls = Array.isArray(f.sqls)
    ? f.sqls.filter((s) => s && typeof s.sql === 'string').map((s) => ({ sql: s.sql, parametros: Array.isArray(s.parametros) ? s.parametros : [] }))
    : [];
  return {
    ferramenta: f.ferramenta,
    modulo: String(f.modulo ?? ''),
    titulo: String(f.titulo ?? ''),
    periodos: f.periodos.filter((p) => p && ehData(String(p.inicio)) && ehData(String(p.fim))).map((p) => ({ rotulo: String(p.rotulo ?? ''), inicio: p.inicio, fim: p.fim })),
    lojas: f.lojas.filter((l) => l && typeof l.id === 'number').map((l) => ({ id: l.id, nome: String(l.nome ?? l.id) })),
    todasAsLojas: f.todasAsLojas === true,
    filtros: Array.isArray(f.filtros) ? f.filtros.filter((x) => x && typeof x.chave === 'string').map((x) => ({ chave: x.chave, valor: x.valor })) : [],
    registros: typeof f.registros === 'number' ? f.registros : 0,
    cortado: f.cortado === true,
    consultadoEm: f.consultadoEm,
    dadosDe: typeof f.dadosDe === 'string' ? f.dadosDe : null,
    sqls: sqls.slice(0, MAX_SQLS),
    ...(sqls.length > MAX_SQLS ? { sqlsOmitidos: sqls.length - MAX_SQLS } : {}),
  };
}
