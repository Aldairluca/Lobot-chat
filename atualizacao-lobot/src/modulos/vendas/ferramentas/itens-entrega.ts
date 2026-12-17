import { z } from 'zod';
import { definirFerramenta, marcadores, type Coluna } from '../../../nucleo/ferramentas.js';
import {
  FRAGMENTOS, JUNCAO_PRODUTO, arred, conferirPeriodo, consultarAte, data, descreverLojas, empresas, formatarData, lojas, pct,
} from '../comum.js';

const NIVEIS = ['produto', 'subgrupo', 'grupo', 'secao'] as const;

export const itensEntrega = definirFerramenta({
  nome: 'itens_entrega',
  titulo: 'Itens que mais vão para entrega',
  descricao:
    'Ranking dos produtos (ou subgrupos, grupos, seções) vendidos para ENTREGA num período, por quantidade ou valor: '
    + 'quantidade e valor vendido que foram para entrega, quantos pedidos, e quanto isso representa do total vendido do item '
    + '(entrega + retirada no balcão). A data é a da venda. Use para "o que mais vai para entrega", "itens pesados de logística".',
  parametros: {
    data_inicio: data.describe('Primeiro dia das vendas (AAAA-MM-DD).'),
    data_fim: data.describe('Último dia das vendas (AAAA-MM-DD), inclusive.'),
    nivel: z.enum(NIVEIS).default('produto').describe('Agrupar por produto (padrão), subgrupo, grupo ou seção.'),
    ordenar_por: z.enum(['quantidade', 'valor', 'pedidos']).default('quantidade').describe('Critério do ranking.'),
    empresas,
    limite: z.number().int().min(1).max(500).default(30).describe('Quantos itens trazer (padrão 30).'),
  },
  exportavel: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    conferirPeriodo(a.data_inicio, a.data_fim);
    const ids = lojas(ctx, a.empresas);
    const dim = FRAGMENTOS[a.nivel];
    // Sem faturamento, o ranking por valor também revelaria o valor vendido: vira por quantidade.
    if (!ctx.perfil.ver_faturamento && a.ordenar_por === 'valor') a.ordenar_por = 'quantidade';
    const ordem = { quantidade: 'A.QTD_ENTREGA DESC', valor: 'A.VALOR_ENTREGA DESC', pedidos: 'A.PEDIDOS_ENTREGA DESC' }[a.ordenar_por];
    const sql = ctx.sql('itens_entrega', {
      DIMENSAO: dim.id,
      JUNCAO: dim.usaProduto ? JUNCAO_PRODUTO : '',
      EMPRESAS: marcadores(ids.length),
      NOME: dim.nome!,
      ORDEM: ordem,
    });
    const r = await consultarAte(ctx, sql, [a.data_inicio, a.data_fim, ...ids], a.limite + 1);
    const linhas = r.linhas.map((l) => {
      const total = Number(l.TOTAL) === 1;
      return {
        codigo: total ? '' : l.DIM,
        nome: total ? 'TOTAL' : String(l.NOME ?? '').trim(),
        qtd_entrega: arred(Number(l.QTD_ENTREGA), 3),
        valor_entrega: arred(Number(l.VALOR_ENTREGA)),
        pedidos: Number(l.PEDIDOS_ENTREGA),
        qtd_total: arred(Number(l.QTD_TOTAL), 3),
        pct_qtd_entrega: pct(Number(l.QTD_ENTREGA), Number(l.QTD_TOTAL)),
        pct_valor_entrega: pct(Number(l.VALOR_ENTREGA), Number(l.VALOR_TOTAL)),
      };
    });
    const unidade = a.nivel === 'produto';
    const colunas: Coluna[] = [
      { chave: 'codigo', titulo: 'Código', tipo: 'texto' },
      { chave: 'nome', titulo: dim.titulo },
      ...(unidade ? [{ chave: 'qtd_entrega', titulo: 'Qtd p/ entrega', tipo: 'decimal' as const }] : []),
      { chave: 'valor_entrega', titulo: 'Valor vendido p/ entrega', tipo: 'moeda' },
      { chave: 'pedidos', titulo: 'Pedidos', tipo: 'inteiro' },
      ...(unidade ? [
        { chave: 'qtd_total', titulo: 'Qtd vendida total', tipo: 'decimal' as const },
        { chave: 'pct_qtd_entrega', titulo: '% qtd p/ entrega', tipo: 'percentual' as const },
      ] : []),
      { chave: 'pct_valor_entrega', titulo: '% valor p/ entrega', tipo: 'percentual' },
    ];
    return {
      titulo: `Itens que mais vão para entrega (por ${a.ordenar_por})`,
      notas: [
        `Vendas de ${formatarData(a.data_inicio)} a ${formatarData(a.data_fim)} · Lojas: ${descreverLojas(ctx, ids)}`,
        'Para entrega = item do pedido na fila dos pontos de entrega 20 (CD) e 24 (Mezanino). Valor = valor vendido do item já com desconto (equivale à venda bruta da tela; devoluções não são descontadas).',
        ...(unidade ? [] : ['Quantidades não são mostradas por grupo porque misturam unidades diferentes (UN, M2, SC...).']),
      ],
      tabelas: [{ nome: 'Itens', colunas, linhas, cortado: r.cortado }],
    };
  },
});
