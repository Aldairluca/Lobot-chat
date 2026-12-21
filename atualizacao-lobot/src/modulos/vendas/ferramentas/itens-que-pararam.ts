import { z } from 'zod';
import { definirFerramenta, marcadores, type Coluna } from '../../../nucleo/ferramentas.js';
import {
  JUNCAO_PRODUTO, arred, conferirDoisPeriodos, consultarAte, descreverLojas, empresas, filtroMix, lojas,
  parametrosDoisPeriodos, parametrosFiltroMix,
} from '../comum.js';

export const itensQuePararam = definirFerramenta({
  nome: 'itens_que_pararam',
  titulo: 'Itens que pararam de vender',
  descricao:
    'Lista os produtos que venderam no período de referência e NÃO venderam no período atual, ou caíram mais que um '
    + 'percentual (queda_minima_pct). Mostra venda na referência e no atual, a queda, o saldo atual em estoque, a data da '
    + 'última venda e da última compra e se o produto está inativo — para separar "acabou o estoque" de "parou de sair". '
    + 'A queda é medida em quantidade (padrão) ou valor, com a referência proporcional ao tamanho do período atual. '
    + 'Ordena pelo valor vendido na referência (o que mais pesava primeiro). Com mostrar_custo_preco, traz também o custo '
    + 'gerencial e o preço de varejo ATUAIS (POLITICA_PRECO_PRODUTO, por loja), a promoção da gestão vigente, a margem atual '
    + 'e o valor do estoque a custo gerencial — para precificar liquidação (ex.: Black Friday).',
  parametros: {
    ...parametrosDoisPeriodos,
    queda_minima_pct: z.number().min(1).max(100).default(100).describe('100 = só os que zeraram (padrão); 50 = caíram metade ou mais.'),
    medir_por: z.enum(['quantidade', 'valor']).default('quantidade').describe('Base da queda: quantidade (padrão) ou venda líquida.'),
    valor_minimo_referencia: z.number().min(0).default(0).describe('Só itens que venderam pelo menos este valor (R$) na referência.'),
    empresas,
    ...parametrosFiltroMix,
    limite: z.number().int().min(1).max(500).default(50).describe('Quantos itens trazer (padrão 50).'),
    mostrar_custo_preco: z.boolean().default(false)
      .describe('Inclui custo gerencial e preço de varejo atuais, promoção vigente, margem atual e valor do estoque a custo gerencial.'),
  },
  exportavel: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    // Sem faturamento: a queda e a ordem vão pela quantidade, e o mínimo em R$ é ignorado (o núcleo tira as colunas
    // de valor). Sem margem: não traz custo/preço/margem (o núcleo também tira as colunas de custo e margem).
    if (!ctx.perfil.ver_faturamento) {
      a.medir_por = 'quantidade';
      a.valor_minimo_referencia = 0;
    }
    if (!ctx.perfil.ver_margem) a.mostrar_custo_preco = false;
    const { fator, nota } = conferirDoisPeriodos(a);
    const ids = lojas(ctx, a.empresas);
    const filtro = filtroMix(a);
    const medida = a.medir_por === 'quantidade' ? ['QTD_REF', 'QTD_ATUAL'] : ['VALOR_REF', 'VALOR_ATUAL'];
    const sql = ctx.sql('itens_que_pararam', {
      EMPRESAS: marcadores(ids.length),
      FILTRO: filtro.sql,
      JUNCAO: filtro.usaProduto ? JUNCAO_PRODUTO : '',
      MEDIDA_REF: medida[0],
      MEDIDA_ATUAL: medida[1],
      ORDEM: ctx.perfil.ver_faturamento ? 'D.VALOR_REF DESC' : 'D.QTD_REF DESC',
    });
    const r = await consultarAte(ctx, sql, [
      a.referencia_inicio, a.referencia_fim, a.referencia_inicio, a.referencia_fim, a.atual_inicio, a.atual_fim,
      ...ids, ...filtro.parametros, fator, fator, a.valor_minimo_referencia, a.queda_minima_pct, ...ids,
    ], a.limite);

    const linhas = r.linhas.map((l) => ({
      codigo: l.PROD,
      nome: String(l.NOME ?? '').trim(),
      qtd_ref: arred(Number(l.QTD_REF), 3),
      qtd_atual: arred(Number(l.QTD_ATUAL), 3),
      valor_ref: arred(Number(l.VALOR_REF)),
      valor_atual: arred(Number(l.VALOR_ATUAL)),
      queda_pct: l.QUEDA_PCT === null ? null : arred(Math.min(Number(l.QUEDA_PCT), 100)),
      saldo_atual: l.SALDO_ATUAL === null ? null : arred(Number(l.SALDO_ATUAL), 3),
      ultima_venda: l.ULTIMA_VENDA,
      ultima_compra: l.ULTIMA_COMPRA,
      situacao: String(l.INATIVO ?? '').trim() === 'T' ? 'inativo'
        : l.SALDO_ATUAL !== null && Number(l.SALDO_ATUAL) <= 0 ? 'sem estoque' : 'com estoque',
    }));

    // Custo gerencial e preço atuais (por loja; consolidado pelas lojas escolhidas, ponderado pelo saldo).
    const extras = new Map<string, Record<string, unknown>>();
    if (a.mostrar_custo_preco && linhas.length) {
      const prods = [...new Set(linhas.map((l) => Number(l.codigo)))];
      const sqlCusto = ctx.sql('custo_preco_atual', { PRODUTOS: marcadores(prods.length), EMPRESAS: marcadores(ids.length) });
      const cp = await ctx.consultar(sqlCusto, [...prods, ...ids]);
      const porProd = new Map<number, Record<string, unknown>[]>();
      for (const x of cp.linhas) porProd.set(Number(x.PROD), [...(porProd.get(Number(x.PROD)) ?? []), x]);
      for (const [prod, lojasProd] of porProd) {
        let saldo = 0; let valor = 0; let emprestado = false;
        const custos: number[] = []; const precos: number[] = []; const promos: number[] = [];
        for (const x of lojasProd) {
          let custo = Number(x.CUSTO ?? 0);
          if (!(custo > 0) && Number(x.MAIOR_CUSTO_REDE ?? 0) > 0) { custo = Number(x.MAIOR_CUSTO_REDE); emprestado = true; }
          const sd = Math.max(0, Number(x.SALDO ?? 0));
          saldo += sd; valor += sd * custo;
          if (custo > 0) custos.push(custo);
          if (Number(x.PRECO ?? 0) > 0) precos.push(Number(x.PRECO));
          if (x.PRECO_PROMOCAO !== null && x.PRECO_PROMOCAO !== undefined) promos.push(Number(x.PRECO_PROMOCAO));
        }
        const custoUnit = saldo > 0 ? valor / saldo : (custos.length ? Math.max(...custos) : null);
        const preco = precos.length ? Math.max(...precos) : null;
        const promo = promos.length ? Math.min(...promos) : null;
        const praticado = promo ?? preco;
        const obs: string[] = [];
        if (emprestado) obs.push('custo emprestado de outra loja (a loja não tem custo próprio)');
        if (custos.length && Math.max(...custos) - Math.min(...custos) > 0.01) obs.push(`custo varia por loja (${arred(Math.min(...custos))} a ${arred(Math.max(...custos))})`);
        if (precos.length && Math.max(...precos) - Math.min(...precos) > 0.01) obs.push(`preço varia por loja (${arred(Math.min(...precos))} a ${arred(Math.max(...precos))})`);
        if (!custoUnit) obs.push('sem custo gerencial');
        extras.set(String(prod), {
          custo_gerencial: custoUnit === null ? null : arred(custoUnit, 4),
          preco_varejo: preco === null ? null : arred(preco),
          preco_promocao: promo === null ? null : arred(promo),
          margem_atual: praticado && custoUnit ? arred(((praticado - custoUnit) / praticado) * 100) : null,
          valor_estoque_custo: arred(valor),
          obs_custo_preco: obs.join('; '),
        });
      }
      for (const l of linhas) Object.assign(l, extras.get(String(l.codigo)) ?? {});
    }

    const colunas: Coluna[] = [
      { chave: 'codigo', titulo: 'Código', tipo: 'texto' },
      { chave: 'nome', titulo: 'Produto' },
      { chave: 'qtd_ref', titulo: 'Qtd ref.', tipo: 'decimal' },
      { chave: 'qtd_atual', titulo: 'Qtd atual', tipo: 'decimal' },
      { chave: 'valor_ref', titulo: 'Venda líq. ref.', tipo: 'moeda' },
      { chave: 'valor_atual', titulo: 'Venda líq. atual', tipo: 'moeda' },
      { chave: 'queda_pct', titulo: 'Queda', tipo: 'percentual' },
      { chave: 'saldo_atual', titulo: 'Saldo atual', tipo: 'decimal' },
      { chave: 'ultima_venda', titulo: 'Última venda', tipo: 'data' },
      { chave: 'ultima_compra', titulo: 'Última compra', tipo: 'data' },
      { chave: 'situacao', titulo: 'Situação' },
      ...(a.mostrar_custo_preco ? [
        { chave: 'custo_gerencial', titulo: 'Custo gerencial atual', tipo: 'moeda' as const },
        { chave: 'preco_varejo', titulo: 'Preço varejo atual', tipo: 'moeda' as const },
        { chave: 'preco_promocao', titulo: 'Preço promoção hoje', tipo: 'moeda' as const },
        { chave: 'margem_atual', titulo: 'Margem atual', tipo: 'percentual' as const },
        { chave: 'valor_estoque_custo', titulo: 'Estoque a custo gerencial', tipo: 'moeda' as const },
        { chave: 'obs_custo_preco', titulo: 'Obs. custo/preço' },
      ] : []),
    ];
    const resumo = linhas.reduce((s, l) => ((s[l.situacao] = (s[l.situacao] ?? 0) + 1), s), {} as Record<string, number>);
    const notas = [
      nota,
      `Empresas: ${descreverLojas(ctx, ids)}`,
      `Critério: ${a.queda_minima_pct >= 100 ? 'sem venda no período atual' : `queda de ${a.queda_minima_pct}% ou mais`} (medida por ${a.medir_por}).`,
      `Saldo atual = hoje, soma dos locais disponíveis para venda das empresas escolhidas. `
        + `Situação dos ${linhas.length} itens: ${Object.entries(resumo).map(([k, v]) => `${v} ${k}`).join(', ') || '—'}.`,
    ];
    if (filtro.descricao) notas.push(filtro.descricao);
    if (a.mostrar_custo_preco) {
      notas.push('Custo gerencial e preço de varejo atuais = POLITICA_PRECO_PRODUTO por loja (custo ponderado pelo saldo das lojas '
        + 'escolhidas; loja sem custo próprio usa o maior custo da rede). Preço = maior varejo entre as lojas; promoção = menor preço '
        + 'da promoção da gestão vigente hoje. Margem atual = (preço praticado − custo) ÷ preço praticado. Nunca usa o custo médio.');
    }
    return {
      titulo: 'Itens que pararam (ou caíram) de vender',
      notas,
      tabelas: [{ nome: 'Itens', colunas, linhas, cortado: r.cortado }],
    };
  },
});
