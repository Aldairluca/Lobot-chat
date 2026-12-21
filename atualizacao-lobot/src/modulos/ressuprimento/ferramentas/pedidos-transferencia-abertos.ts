import { z } from 'zod';
import { definirFerramenta } from '../../../nucleo/ferramentas.js';
import {
  NOME_ETAPA, carregarProdutos, carregarRgPendentes, carregarTransferencias, dias, envolveLojaDoPerfil, hoje, loja, parametroLoja, rota,
  somarDias,
} from '../comum.js';
import { PADROES } from '../motor.js';

export const pedidosTransferenciaAbertos = definirFerramenta({
  nome: 'pedidos_transferencia_abertos',
  titulo: 'Pedidos de transferência em aberto',
  descricao:
    'Itens de pedidos de transferência ainda não recebidos no destino (etapas a aberto, b em separação, c transferido '
    + 'aguardando entrada) e pedidos R/G da gestão de transferência pendentes de importação na origem. Destino real pelo '
    + 'ponto de entrega (o cabeçalho do CISS diz CD por engano). Mostra idade, dias na etapa atual, marca os PARADOS '
    + '(abertos há mais de dias_parado) e os DUPLICADOS (mesmo produto para o mesmo destino em mais de um pedido aberto).',
  parametros: {
    loja_destino: parametroLoja.optional().describe('Destino (1 Matriz, 2 Manoa, 3 CD, 4 Terra Nova). Vazio = todos.'),
    origem: parametroLoja.optional().describe('Origem. Vazio = todas.'),
    incluir_pedido_cliente: z.boolean().default(false).describe('Inclui transferências para atender pedido de cliente (padrão: só reposição).'),
    dias_parado: z.number().int().min(1).max(60).default(PADROES.diasParado).describe('Aberto há mais destes dias = parado (padrão 7).'),
    desde_dias: z.number().int().min(7).max(180).default(90).describe('Olha pedidos feitos nos últimos N dias (padrão 90).'),
    limite: z.number().int().min(1).max(500).default(200).describe('Linhas a mostrar (padrão 200).'),
  },
  exportavel: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    if (a.loja_destino) loja(a.loja_destino);
    if (a.origem) loja(a.origem);
    const h = hoje();
    const desde = somarDias(h, -a.desde_dias);
    const itens = (await carregarTransferencias(ctx, desde, { abertos: true }))
      .filter((t) => envolveLojaDoPerfil(ctx, t.orig, t.dest) && (a.incluir_pedido_cliente || t.tipo === 'R')
        && (!a.loja_destino || t.dest === a.loja_destino) && (!a.origem || t.orig === a.origem));
    const rgs = (await carregarRgPendentes(ctx, desde))
      .filter((r) => envolveLojaDoPerfil(ctx, r.orig, r.dest) && (!a.loja_destino || r.dest === a.loja_destino) && (!a.origem || r.orig === a.origem));
    const info = await carregarProdutos(ctx, [...itens.map((t) => t.prod), ...rgs.map((r) => r.prod), 0]);

    const chave = (prod: number, dest: number | null) => `${prod}-${dest}`;
    const contagem = new Map<string, number>();
    for (const t of itens) contagem.set(chave(t.prod, t.dest), (contagem.get(chave(t.prod, t.dest)) ?? 0) + 1);
    for (const r of rgs) contagem.set(chave(r.prod, r.dest), (contagem.get(chave(r.prod, r.dest)) ?? 0) + 1);

    const linhas = [
      ...itens.map((t) => {
        const inicioEtapa = t.etapa === 'c' ? t.dtNota : t.etapa === 'b' ? (t.dtPrecarga ?? t.dtPedido) : t.dtPedido;
        const idade = dias(t.dtPedido, h);
        return {
          rota: rota(t.orig, t.dest), pedido: t.pedido, rg: t.rg ?? '', data: t.dtPedido, idade,
          etapa: NOME_ETAPA[t.etapa] + (t.etapa === 'b' && t.sitconf ? ` (conferência ${t.sitconf})` : ''),
          dias_etapa: inicioEtapa ? dias(inicioEtapa, h) : null, nota: t.numnota ?? '',
          prod: t.prod, nome: info.get(t.prod)?.nome ?? '', qtd: t.qtd, tipo: t.tipo === 'R' ? 'reposição' : 'pedido de cliente',
          situacao: idade > a.dias_parado ? 'PARADO' : 'no prazo',
          duplicado: (contagem.get(chave(t.prod, t.dest)) ?? 0) > 1 ? 'DUPLICADO' : '',
          cabecalho: t.empCab && t.empCab !== t.dest ? `cabeçalho diz ${rota(t.orig, t.empCab).split(' → ')[1]}` : '',
        };
      }),
      ...rgs.map((r) => {
        const idade = dias(r.dtPedido, h);
        return {
          rota: rota(r.orig, r.dest), pedido: '', rg: r.rg, data: r.dtPedido, idade, etapa: 'R/G pendente (falta importar na origem)',
          dias_etapa: idade, nota: '', prod: r.prod, nome: info.get(r.prod)?.nome ?? '', qtd: r.qtd, tipo: 'reposição',
          situacao: idade > a.dias_parado ? 'PARADO' : 'no prazo',
          duplicado: (contagem.get(chave(r.prod, r.dest)) ?? 0) > 1 ? 'DUPLICADO' : '', cabecalho: '',
        };
      }),
    ].sort((x, y) => x.rota.localeCompare(y.rota) || String(x.data).localeCompare(String(y.data)));

    const resumo = new Map<string, { rota: string; etapa: string; itens: number; pedidos: Set<string>; parados: number; idadeMax: number }>();
    for (const l of linhas) {
      const k = `${l.rota}|${l.etapa}`;
      const x = resumo.get(k) ?? { rota: l.rota, etapa: l.etapa, itens: 0, pedidos: new Set<string>(), parados: 0, idadeMax: 0 };
      x.itens++; x.pedidos.add(String(l.pedido || `RG${l.rg}`)); if (l.situacao === 'PARADO') x.parados++; x.idadeMax = Math.max(x.idadeMax, l.idade);
      resumo.set(k, x);
    }
    const teto = ctx.exportacao ? ctx.maxLinhas : Math.min(a.limite, ctx.maxLinhas);
    return {
      titulo: 'Pedidos de transferência em aberto',
      notas: [
        `Pedidos dos últimos ${a.desde_dias} dias ainda não recebidos · ${a.incluir_pedido_cliente ? 'reposição e pedido de cliente' : 'só reposição'}.`,
        'Etapas por item: a) aberto, b) em separação (pré-carga), c) transferido (nota emitida, aguardando entrada no destino). '
          + 'Destino real = ponto de entrega / nota (o cabeçalho do CISS diz CD na reposição).',
        `PARADO = aberto há mais de ${a.dias_parado} dias. DUPLICADO = mesmo produto para o mesmo destino em mais de um pedido aberto (inclui R/G pendente).`,
      ],
      tabelas: [
        {
          nome: 'Resumo por rota e etapa',
          colunas: [
            { chave: 'rota', titulo: 'Rota' }, { chave: 'etapa', titulo: 'Etapa' }, { chave: 'itens', titulo: 'Itens', tipo: 'inteiro' },
            { chave: 'pedidos', titulo: 'Pedidos', tipo: 'inteiro' }, { chave: 'parados', titulo: 'Parados', tipo: 'inteiro' },
            { chave: 'idadeMax', titulo: 'Idade máx (d)', tipo: 'inteiro' },
          ],
          linhas: [...resumo.values()].map((x) => ({ ...x, pedidos: x.pedidos.size })),
        },
        {
          nome: 'Itens',
          colunas: [
            { chave: 'rota', titulo: 'Rota' }, { chave: 'pedido', titulo: 'Pedido', tipo: 'texto' }, { chave: 'rg', titulo: 'R/G', tipo: 'texto' },
            { chave: 'data', titulo: 'Data', tipo: 'data' }, { chave: 'idade', titulo: 'Idade (d)', tipo: 'inteiro' },
            { chave: 'etapa', titulo: 'Etapa' }, { chave: 'dias_etapa', titulo: 'Dias na etapa', tipo: 'inteiro' }, { chave: 'nota', titulo: 'Nota', tipo: 'texto' },
            { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'nome', titulo: 'Produto' }, { chave: 'qtd', titulo: 'Qtd', tipo: 'decimal' },
            { chave: 'tipo', titulo: 'Tipo' }, { chave: 'situacao', titulo: 'Situação' }, { chave: 'duplicado', titulo: 'Duplicado' },
            { chave: 'cabecalho', titulo: 'Obs.' },
          ],
          linhas: linhas.slice(0, teto),
          cortado: linhas.length > teto,
        },
      ],
    };
  },
});
