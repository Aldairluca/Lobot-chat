import { definirFerramenta, type Coluna } from '../../../nucleo/ferramentas.js';
import {
  LOJAS, NOME_ETAPA, arred, carregarPedidosCompra, carregarPrazoFornecedor, carregarProdutos, carregarRgPendentes,
  carregarRuptura, carregarSaldo, carregarTransferencias, carregarVendaMes, dias, envolveLojaDoPerfil, exigirLojaDoPerfil, hoje, loja,
  lojaDoPerfil, meses, nomeLoja,
  parametroLoja, produtosParam, rota, somarDias,
} from '../comum.js';
import { PADROES, calcularDemanda, preverPedidoCompra, sugerirTransferencias, textoMeses } from '../motor.js';
import { COLUNAS_SUGESTAO } from './sugestao-transferencia.js';

export const situacaoItem = definirFerramenta({
  nome: 'situacao_item',
  titulo: 'Situação de itens nas lojas',
  descricao:
    'Para um ou mais produtos (IDSUBPRODUTO): saldo, reservado e disponível em cada loja; venda mês a mês (com ruptura e '
    + 'promoção marcadas) e cobertura; pedidos de transferência dos últimos 60 dias com a etapa de cada item e quanto tempo '
    + 'ficou em cada etapa (pedido → pré-carga → nota → entrada no destino); R/G pendentes; pedidos de compra em aberto por '
    + 'loja com previsão e atraso. Com loja_destino, inclui a sugestão de transferência desses itens para a loja.',
  parametros: {
    produtos: produtosParam.describe('Códigos dos produtos (IDSUBPRODUTO), até 50.'),
    loja_destino: parametroLoja.optional().describe('Se informada, inclui a sugestão de transferência para esta loja.'),
  },
  exportavel: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    const h = hoje();
    const ms = meses(h);
    const prods = [...new Set(a.produtos)];
    const info = await carregarProdutos(ctx, prods);
    const nome = (p: number) => info.get(p)?.nome ?? '(código inexistente)';
    const emps = LOJAS.map((l) => l.emp);

    // Estoque e venda por loja
    const venda = await carregarVendaMes(ctx, ms, emps, prods);
    const estoque: Record<string, unknown>[] = [];
    for (const l of LOJAS) {
      const saldo = await carregarSaldo(ctx, l.emp, prods);
      const rup = await carregarRuptura(ctx, ms, l.emp, prods);
      for (const p of prods) {
        const s = saldo.get(p) ?? { saldo: 0, reservado: 0, disponivel: 0 };
        const d = calcularDemanda(venda.get(l.emp)?.get(p), rup.get(p), ms, s.saldo);
        estoque.push({
          prod: p, nome: nome(p), loja: l.nome, saldo: s.saldo, reservado: s.reservado, disponivel: s.disponivel,
          venda: textoMeses(d, ms), demanda: d.mensal === null ? null : arred(d.mensal, 1),
          cobertura: d.diaria > 0 ? arred(Math.max(0, s.disponivel) / d.diaria, 0) : null,
          desde: d.desde && d.desde !== ms[ms.length - 1].ini ? d.desde : null,
        });
      }
    }

    // Transferências (60 dias) com tempo por etapa
    // Estoque: todas as lojas. Transferências, R/G e pedidos de compra: só os que envolvem as lojas do perfil.
    const transf = (await carregarTransferencias(ctx, somarDias(h, -60), { produtos: prods })).filter((t) => envolveLojaDoPerfil(ctx, t.orig, t.dest));
    const linhasTransf = transf.map((t) => ({
      prod: t.prod, nome: nome(t.prod), rota: rota(t.orig, t.dest), tipo: t.tipo === 'R' ? 'reposição' : 'pedido de cliente',
      pedido: t.pedido, rg: t.rg ?? '', qtd: t.qtd, etapa: NOME_ETAPA[t.etapa],
      dt_pedido: t.dtPedido, dt_precarga: t.dtPrecarga, nota: t.numnota ?? '', dt_nota: t.dtNota, dt_entrada: t.dtReceb,
      d_ate_precarga: t.dtPrecarga ? dias(t.dtPedido, t.dtPrecarga) : null,
      d_ate_nota: t.dtNota ? dias(t.dtPrecarga && t.dtPrecarga < t.dtNota ? t.dtPrecarga : t.dtPedido, t.dtNota) : null,
      d_nota_entrada: t.dtNota && t.dtReceb ? dias(t.dtNota, t.dtReceb) : null,
      d_total: t.dtReceb ? dias(t.dtPedido, t.dtReceb) : null,
      idade: ['a', 'b', 'c'].includes(t.etapa) ? dias(t.dtPedido, h) : null,
    }));
    const rgs = (await carregarRgPendentes(ctx, somarDias(h, -60), prods)).filter((r) => envolveLojaDoPerfil(ctx, r.orig, r.dest)).map((r) => ({
      prod: r.prod, nome: nome(r.prod), rota: rota(r.orig, r.dest), rg: r.rg, data: r.dtPedido, qtd: r.qtd, idade: dias(r.dtPedido, h),
    }));

    // Pedidos de compra
    const prazoForn = await carregarPrazoFornecedor(ctx);
    const pcs = (await carregarPedidosCompra(ctx, emps, prods)).filter((pc) => lojaDoPerfil(ctx, pc.emp)).map((pc) => preverPedidoCompra(pc, prazoForn, PADROES.folgaDias, h)).map((x) => ({
      prod: x.pc.prod, nome: nome(x.pc.prod), loja: nomeLoja(x.pc.emp), pedido: x.pc.pedido, fornecedor: x.pc.nomeFornecedor,
      emissao: x.pc.emissao, previsao: x.previsao, fonte: x.fonte, pedida: x.pc.pedida, recebida: x.pc.recebida, saldo: x.pc.saldo,
      emb: x.pc.unPorEmb, situacao: x.atraso > 0 ? `atrasado ${x.atraso} d` : `no prazo (faltam ${dias(h, x.previsao)} d)`,
    }));

    const tabelas = [
      {
        nome: 'Estoque e venda por loja',
        colunas: [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'nome', titulo: 'Produto' }, { chave: 'loja', titulo: 'Loja' },
          { chave: 'saldo', titulo: 'Saldo', tipo: 'decimal' }, { chave: 'reservado', titulo: 'Reservado', tipo: 'decimal' },
          { chave: 'disponivel', titulo: 'Disponível', tipo: 'decimal' }, { chave: 'venda', titulo: 'Venda por mês' },
          { chave: 'demanda', titulo: 'Demanda/mês', tipo: 'decimal' }, { chave: 'cobertura', titulo: 'Cobertura (d)', tipo: 'inteiro' },
          { chave: 'desde', titulo: 'Na loja desde', tipo: 'data' },
        ] as Coluna[],
        linhas: estoque,
      },
      {
        nome: 'Pedidos de transferência (últimos 60 dias) e tempo em cada etapa',
        colunas: [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'rota', titulo: 'Rota' }, { chave: 'tipo', titulo: 'Tipo' },
          { chave: 'pedido', titulo: 'Pedido', tipo: 'texto' }, { chave: 'rg', titulo: 'R/G', tipo: 'texto' }, { chave: 'qtd', titulo: 'Qtd', tipo: 'decimal' },
          { chave: 'etapa', titulo: 'Etapa' }, { chave: 'dt_pedido', titulo: 'Pedido em', tipo: 'data' }, { chave: 'dt_precarga', titulo: 'Pré-carga', tipo: 'data' },
          { chave: 'nota', titulo: 'Nota', tipo: 'texto' }, { chave: 'dt_nota', titulo: 'Nota em', tipo: 'data' }, { chave: 'dt_entrada', titulo: 'Entrada destino', tipo: 'data' },
          { chave: 'd_ate_precarga', titulo: 'd pedido→pré-carga', tipo: 'inteiro' }, { chave: 'd_ate_nota', titulo: 'd até nota', tipo: 'inteiro' },
          { chave: 'd_nota_entrada', titulo: 'd nota→entrada', tipo: 'inteiro' }, { chave: 'd_total', titulo: 'd pedido→entrada', tipo: 'inteiro' },
          { chave: 'idade', titulo: 'Aberto há (d)', tipo: 'inteiro' },
        ] as Coluna[],
        linhas: linhasTransf,
      },
      {
        nome: 'R/G pendentes (falta importar na origem)',
        colunas: [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'rota', titulo: 'Rota' }, { chave: 'rg', titulo: 'R/G', tipo: 'texto' },
          { chave: 'data', titulo: 'Data', tipo: 'data' }, { chave: 'qtd', titulo: 'Qtd', tipo: 'decimal' }, { chave: 'idade', titulo: 'Há (d)', tipo: 'inteiro' },
        ] as Coluna[],
        linhas: rgs,
      },
      {
        nome: 'Pedidos de compra em aberto (por loja e item, em unidade)',
        colunas: [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'loja', titulo: 'Loja' }, { chave: 'pedido', titulo: 'Pedido', tipo: 'texto' },
          { chave: 'fornecedor', titulo: 'Fornecedor' }, { chave: 'emissao', titulo: 'Emissão', tipo: 'data' }, { chave: 'previsao', titulo: 'Previsão', tipo: 'data' },
          { chave: 'fonte', titulo: 'Origem da previsão' }, { chave: 'pedida', titulo: 'Pedida (un)', tipo: 'decimal' },
          { chave: 'recebida', titulo: 'Recebida (un)', tipo: 'decimal' }, { chave: 'saldo', titulo: 'Saldo (un)', tipo: 'decimal' },
          { chave: 'emb', titulo: 'Un/emb.', tipo: 'decimal' }, { chave: 'situacao', titulo: 'Situação' },
        ] as Coluna[],
        linhas: pcs,
      },
    ];
    const notas = [
      `Venda por mês de ${ms[ms.length - 1].rotulo} até hoje (${ms[0].rotulo} parcial): r = ruptura (mês desconsiderado), ^ = pico amortecido. Disponível = saldo − reservado no local vendável.`,
      'Etapas: a) aberto, b) em separação, c) transferido aguardando entrada, d) recebido, e) cancelado. Destino real pelo ponto de entrega/nota.',
    ];
    if (a.loja_destino) {
      const dest = loja(a.loja_destino).emp;
      exigirLojaDoPerfil(ctx, dest);
      const s = await sugerirTransferencias(ctx, {
        lojaDestino: dest, produtos: prods, metaDias: PADROES.metaDias, minimoExposicao: PADROES.minimoExposicao,
        diasExcessoOrigem: PADROES.diasExcessoOrigem, diasMinimosOrigem: PADROES.diasMinimosOrigem, diasParado: PADROES.diasParado,
        folgaDias: PADROES.folgaDias, terraNovaCede: false, incluirGranelPiso: true,
      });
      tabelas.push({ nome: `Sugestão para ${nomeLoja(dest)} (parâmetros padrão)`, colunas: COLUNAS_SUGESTAO, linhas: s.linhas as unknown as Record<string, unknown>[] });
      const motivos = [
        ...s.listas.naoTransferir.map((x) => `${x.prod}: não transferir — ${x.motivo}`),
        ...s.listas.semOrigem.map((x) => `${x.prod}: necessidade ${x.necessidade} sem origem com sobra (${x.origens})`),
        ...s.listas.terraNova.map((x) => `${x.prod}: Terra Nova é opção — ${x.motivo}`),
      ];
      notas.push(...motivos.slice(0, 20));
      if (!s.linhas.length && !motivos.length) notas.push(`Sem necessidade de transferência para ${nomeLoja(dest)} nesses itens.`);
    }
    return { titulo: `Situação de ${prods.length} item(ns)`, notas, tabelas };
  },
});
