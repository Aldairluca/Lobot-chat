import { z } from 'zod';
import { definirFerramenta, marcadores, type Coluna } from '../../../nucleo/ferramentas.js';
import { arred, conferirPeriodo, data, descreverLojas, empresas, formatarData, lojas, pct } from '../comum.js';

export const entregasPeriodo = definirFerramenta({
  nome: 'entregas_periodo',
  titulo: 'Entregas por loja e por dia',
  descricao:
    'Quantidade de entregas (pedidos de venda entregues pelos pontos de entrega do CD e do Mezanino) por loja e por dia, '
    + 'num período. Base "saida" (padrão): dia em que a mercadoria saiu para entrega. Base "prevista": dia previsto de entrega, '
    + 'com quantas já saíram. A loja é a que fez a venda. Transferências entre lojas não contam. '
    + 'Use para "quantas entregas fizemos por dia", "qual loja mais gera entrega", "entregas previstas para a semana".',
  parametros: {
    data_inicio: data.describe('Primeiro dia (AAAA-MM-DD).'),
    data_fim: data.describe('Último dia (AAAA-MM-DD), inclusive.'),
    base: z.enum(['saida', 'prevista']).default('saida').describe('saida = data real de saída (padrão); prevista = data prevista de entrega.'),
    empresas,
  },
  exportavel: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    conferirPeriodo(a.data_inicio, a.data_fim);
    const ids = lojas(ctx, a.empresas);
    const sql = ctx.sql(a.base === 'saida' ? 'entregas_saida' : 'entregas_prevista', { EMPRESAS: marcadores(ids.length) });
    const r = await ctx.consultar(sql, [a.data_inicio, a.data_fim, ...ids]);

    const nome = (id: number) => ctx.dicionario.nomeEmpresa(id);
    const prevista = a.base === 'prevista';
    const porDia = new Map<string, Record<string, unknown>>();
    const resumo: Record<string, unknown>[] = [];
    let geral: Record<string, unknown> | undefined;
    for (const l of r.linhas) {
      const semDia = Number(l.SEM_DIA) === 1, semEmp = Number(l.SEM_EMP) === 1;
      const entregas = Number(l.ENTREGAS);
      const celula = prevista ? `${entregas} (${Number(l.JA_SAIRAM)} saíram)` : entregas;
      if (!semDia) {
        const dia = String(l.DIA).slice(0, 10);
        const linha = porDia.get(dia) ?? { dia };
        if (semEmp) linha.total = celula;
        else linha[`emp_${l.EMP}`] = celula;
        porDia.set(dia, linha);
        continue;
      }
      const item = {
        empresa: semEmp ? 'TOTAL' : nome(Number(l.EMP)),
        entregas,
        itens: Number(l.ITENS),
        ...(prevista ? { ja_sairam: Number(l.JA_SAIRAM), ja_sairam_pct: pct(Number(l.JA_SAIRAM), entregas) } : { qtd: arred(Number(l.QTD), 3) }),
      };
      if (semEmp) geral = item;
      else resumo.push(item);
    }
    const dias = [...porDia.values()];
    const diasComEntrega = dias.length;
    for (const item of [...resumo, ...(geral ? [geral] : [])]) {
      (item as Record<string, unknown>).media_dia = diasComEntrega ? arred(Number(item.entregas) / diasComEntrega, 1) : null;
    }

    const colunasDia: Coluna[] = [
      { chave: 'dia', titulo: 'Dia', tipo: 'data' },
      ...ids.map((id) => ({ chave: `emp_${id}`, titulo: nome(id), tipo: prevista ? 'texto' as const : 'inteiro' as const })),
      { chave: 'total', titulo: 'Total', tipo: prevista ? 'texto' : 'inteiro' },
    ];
    const colunasResumo: Coluna[] = [
      { chave: 'empresa', titulo: 'Loja (venda)' },
      { chave: 'entregas', titulo: 'Entregas', tipo: 'inteiro' },
      { chave: 'itens', titulo: 'Itens', tipo: 'inteiro' },
      ...(prevista
        ? [{ chave: 'ja_sairam', titulo: 'Já saíram', tipo: 'inteiro' as const }, { chave: 'ja_sairam_pct', titulo: '% saíram', tipo: 'percentual' as const }]
        : []),
      { chave: 'media_dia', titulo: 'Média/dia c/ entrega', tipo: 'decimal' },
    ];
    return {
      titulo: `Entregas por loja e por dia (${prevista ? 'data prevista' : 'data de saída'})`,
      notas: [
        `Período: ${formatarData(a.data_inicio)} a ${formatarData(a.data_fim)} · Lojas: ${descreverLojas(ctx, ids)}`,
        'Entrega = pedido de venda com itens nos pontos de entrega 20 (CD) e 24 (Mezanino). Um pedido que sai em dois dias '
          + 'conta nos dois dias, mas uma vez só no total da loja.',
        prevista
          ? '"Saíram" = todos os itens do pedido previstos naquele dia já saíram para entrega (não é confirmação de recebimento).'
          : 'Saída = mercadoria despachada (PRODUTO_RETIRADO). A confirmação de recebimento no CISS é feita em poucas entregas, por isso não é usada.',
      ],
      tabelas: [
        { nome: 'Resumo por loja', colunas: colunasResumo, linhas: [...(geral ? [geral] : []), ...resumo] },
        { nome: 'Entregas por dia', colunas: colunasDia, linhas: dias },
      ],
    };
  },
});
