import { z } from 'zod';
import { definirFerramenta, marcadores, type Coluna } from '../../../nucleo/ferramentas.js';
import { arred, conferirPeriodo, consultarAte, data, descreverLojas, empresas, formatarData, lojas } from '../comum.js';

/** Dimensões sobre OP (ORCAMENTO_PROD) e O (ORCAMENTO); nomes sobre A.DIM. */
const NIVEIS = {
  produto: {
    titulo: 'Produto', id: 'OP.IDSUBPRODUTO', juncao: '',
    nome: '(SELECT PP.DESCRCOMPRODUTO FROM DBA.PRODUTO_GRADE PG JOIN DBA.PRODUTO PP ON PP.IDPRODUTO = PG.IDPRODUTO WHERE PG.IDSUBPRODUTO = A.DIM)',
  },
  grupo: {
    titulo: 'Grupo', id: 'COALESCE(P.IDGRUPO, -1)', juncao: 'LEFT JOIN DBA.PRODUTO P ON P.IDPRODUTO = OP.IDPRODUTO',
    nome: '(SELECT G.DESCRGRUPO FROM DBA.GRUPO G WHERE G.IDGRUPO = A.DIM)',
  },
  origem: { titulo: 'Loja de origem', id: 'O.IDEMPRESA', juncao: '', nome: 'CAST(NULL AS VARCHAR(1))' },
  loja_venda: { titulo: 'Loja que vendeu', id: 'OP.IDEMPRESAORIGEM', juncao: '', nome: 'CAST(NULL AS VARCHAR(1))' },
} as const;

export const transferenciasCd = definirFerramenta({
  nome: 'transferencias_cd',
  titulo: 'Transferências para o CD (entregas)',
  descricao:
    'Itens que mais são transferidos das lojas para o CD para atender pedidos de ENTREGA (toda venda com entrega gera um '
    + 'pedido de transferência da loja para o CD, de onde a entrega sai). Por produto (padrão), grupo, loja de origem ou loja '
    + 'que vendeu: quantidade transferida, valor da transferência, número de transferências e de vendas atendidas. '
    + 'O filtro "empresas" é a loja de ORIGEM da transferência. Data = data do pedido de transferência.',
  parametros: {
    data_inicio: data.describe('Primeiro dia (AAAA-MM-DD).'),
    data_fim: data.describe('Último dia (AAAA-MM-DD), inclusive.'),
    agrupar_por: z.enum(['produto', 'grupo', 'origem', 'loja_venda']).default('produto').describe('Dimensão das linhas.'),
    ordenar_por: z.enum(['quantidade', 'transferencias', 'valor']).default('transferencias').describe('Critério do ranking.'),
    empresas,
    limite: z.number().int().min(1).max(500).default(30).describe('Quantas linhas trazer (padrão 30).'),
  },
  exportavel: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    conferirPeriodo(a.data_inicio, a.data_fim);
    const ids = lojas(ctx, a.empresas);
    const n = NIVEIS[a.agrupar_por];
    const ordem = { quantidade: 'A.QTD DESC', transferencias: 'A.TRANSFERENCIAS DESC', valor: 'A.VALOR DESC' }[a.ordenar_por];
    const sql = ctx.sql('transferencias_cd', {
      DIMENSAO: n.id, JUNCAO: n.juncao, EMPRESAS: marcadores(ids.length), NOME: n.nome, ORDEM: ordem,
    });
    const r = await consultarAte(ctx, sql, [a.data_inicio, a.data_fim, ...ids], a.limite + 1);
    const porLoja = a.agrupar_por === 'origem' || a.agrupar_por === 'loja_venda';
    const linhas = r.linhas.map((l) => {
      const total = Number(l.TOTAL) === 1;
      return {
        codigo: total || porLoja ? '' : l.DIM,
        nome: total ? 'TOTAL' : porLoja ? ctx.dicionario.nomeEmpresa(Number(l.DIM)) : String(l.NOME ?? '').trim(),
        qtd: arred(Number(l.QTD), 3),
        valor: arred(Number(l.VALOR)),
        transferencias: Number(l.TRANSFERENCIAS),
        vendas_atendidas: Number(l.VENDAS_ATENDIDAS),
        itens: Number(l.ITENS),
      };
    });
    const colunas: Coluna[] = [
      ...(porLoja ? [] : [{ chave: 'codigo', titulo: 'Código', tipo: 'texto' as const }]),
      { chave: 'nome', titulo: n.titulo },
      ...(a.agrupar_por === 'produto' ? [{ chave: 'qtd', titulo: 'Qtd transferida', tipo: 'decimal' as const }] : []),
      { chave: 'valor', titulo: 'Valor transferido', tipo: 'moeda' },
      { chave: 'transferencias', titulo: 'Transferências', tipo: 'inteiro' },
      { chave: 'vendas_atendidas', titulo: 'Vendas atendidas', tipo: 'inteiro' },
      { chave: 'itens', titulo: 'Linhas de item', tipo: 'inteiro' },
    ];
    return {
      titulo: `Transferências para o CD para atender entregas (por ${n.titulo.toLowerCase()})`,
      notas: [
        `Pedidos de transferência de ${formatarData(a.data_inicio)} a ${formatarData(a.data_fim)} · Origem: ${descreverLojas(ctx, ids)}`,
        'Só transferências ligadas a uma venda e com destino aos pontos de entrega 20 (CD) e 24 (Mezanino); canceladas ficam de fora. '
          + 'Valor = valor do item no pedido de transferência (não é venda).',
      ],
      tabelas: [{ nome: 'Transferências', colunas, linhas, cortado: r.cortado }],
    };
  },
});
