import { z } from 'zod';
import { definirFerramenta, marcadores, type ContextoFerramenta } from '../../../nucleo/ferramentas.js';
import {
  arred, br, carregarPrazoFornecedor, carregarProdutos, emLotes, hoje, loja, lojaDoPerfil, nomeLoja, num, parametroLoja, somarDias,
  txtData, type PedidoCompra,
} from '../comum.js';
import { PADROES, preverPedidoCompra } from '../motor.js';

/**
 * Pedidos de compra a fornecedor em aberto, por fornecedor e por pedido: parcialmente atendidos (já chegou parte) e
 * sem nenhum recebimento, com atraso pela previsão (a mesma do situacao_item). Só consulta: nunca sugere compra.
 */

interface PedidoResumo {
  emp: number; fornecedor: number; nomeFornecedor: string; pedido: number; emissao: string; diasEntrega: number; bloqueado: boolean;
  itens: number; itensAbertos: number; itensComRecebimento: number; valPedido: number; valRecebido: number; valAberto: number;
}

interface ItemAberto extends PedidoCompra { valSaldo: number | null }

const chave = (emp: number, fornecedor: number, pedido: number) => `${emp}-${fornecedor}-${pedido}`;

async function carregarResumo(ctx: ContextoFerramenta, desde: string, emps: number[], fornecedor?: number): Promise<PedidoResumo[]> {
  const sql = ctx.sql('pedidos_compra_resumo', {
    EMPRESAS: marcadores(emps.length),
    FILTRO_FORNECEDOR: fornecedor ? 'AND P.IDCLIFOR = ?' : '',
  });
  const r = await ctx.consultarDados(sql, [desde, ...emps, ...(fornecedor ? [fornecedor] : [])]);
  return r.linhas.map((l) => ({
    emp: num(l.EMP), fornecedor: num(l.FORNECEDOR), nomeFornecedor: String(l.NOME_FORNECEDOR ?? '').trim(), pedido: num(l.PEDIDO),
    emissao: txtData(l.EMISSAO)!, diasEntrega: num(l.DIASENTREGA), bloqueado: String(l.BLOQUEADO) === 'T',
    itens: num(l.ITENS), itensAbertos: num(l.ITENS_ABERTOS), itensComRecebimento: num(l.ITENS_COM_RECEBIMENTO),
    valPedido: num(l.VAL_PEDIDO), valRecebido: num(l.VAL_RECEBIDO), valAberto: num(l.VAL_ABERTO),
  }));
}

async function carregarItens(ctx: ContextoFerramenta, desde: string, emps: number[], fornecedor?: number, produtos?: number[]): Promise<ItemAberto[]> {
  const um = async (lote?: number[]) => {
    const sql = ctx.sql('pedidos_compra_itens', {
      EMPRESAS: marcadores(emps.length),
      FILTRO_FORNECEDOR: fornecedor ? 'AND P.IDCLIFOR = ?' : '',
      FILTRO_PRODUTO: lote?.length ? `AND I.IDSUBPRODUTO IN (${marcadores(lote.length)})` : '',
    });
    return (await ctx.consultarDados(sql, [desde, ...emps, ...(fornecedor ? [fornecedor] : []), ...(lote ?? [])])).linhas;
  };
  const linhas = produtos?.length ? await emLotes(produtos, um) : await um();
  return linhas.map((l) => ({
    emp: num(l.EMP), fornecedor: num(l.FORNECEDOR), nomeFornecedor: '', pedido: num(l.PEDIDO), emissao: txtData(l.EMISSAO)!,
    diasEntrega: num(l.DIASENTREGA), dtEntrega: txtData(l.DTENTREGA), prod: num(l.PROD), pedida: num(l.PEDIDA),
    recebida: num(l.RECEBIDA), saldo: num(l.SALDO),
    unPorEmb: l.UN_POR_EMB === null || l.UN_POR_EMB === undefined ? null : arred(Number(l.UN_POR_EMB), 2),
    valSaldo: l.VAL_SALDO === null || l.VAL_SALDO === undefined ? null : Number(l.VAL_SALDO),
  }));
}

const normalizar = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const pedidosCompraAbertos = definirFerramenta({
  nome: 'pedidos_compra_abertos',
  titulo: 'Pedidos de compra em aberto',
  descricao:
    'Lista os pedidos de COMPRA a fornecedor em aberto: resumo por fornecedor, lista de pedidos e itens com saldo a '
    + 'receber. Situação do pedido: PARCIAL (parcialmente atendido: já chegou parte e ainda falta item) ou SEM RECEBIMENTO '
    + '(nada chegou). Mostra previsão de chegada e ATRASO (previsão do item, prazo digitado ou mediana real do fornecedor), '
    + 'valor do pedido e valor em aberto pelo preço do pedido. Filtra por loja que recebe, fornecedor (código ou parte do '
    + 'nome), situação, só atrasados ou produtos. Use para "pedidos parcialmente atendidos", "o que falta chegar do '
    + 'fornecedor X", "pedidos de compra atrasados". Só consulta: nunca sugere compra.',
  parametros: {
    loja: parametroLoja.optional().describe('Loja que recebe (1 Matriz, 2 Manoa, 3 CD, 4 Terra Nova). Vazio = todas as do perfil.'),
    fornecedor: z.number().int().positive().optional().describe('Código do fornecedor no CISS (IDCLIFOR).'),
    nome_fornecedor: z.string().trim().min(2).max(60).optional().describe('Parte do nome do fornecedor (sem diferenciar acento e maiúscula).'),
    situacao: z.enum(['todos', 'parcial', 'sem_recebimento']).default('todos')
      .describe('parcial = parcialmente atendidos; sem_recebimento = nada chegou; todos = os dois.'),
    so_atrasados: z.boolean().default(false).describe('Só pedidos com algum item já atrasado pela previsão.'),
    produtos: z.array(z.number().int().positive()).min(1).max(50).optional().describe('Só pedidos que têm estes produtos em aberto (códigos).'),
    desde_dias: z.number().int().min(30).max(730).default(365).describe('Olha pedidos emitidos nos últimos N dias (padrão 365).'),
    detalhar_itens: z.boolean().default(true).describe('Traz a tabela de itens em aberto (padrão sim).'),
    limite: z.number().int().min(1).max(500).default(200).describe('Linhas a mostrar por tabela (padrão 200).'),
  },
  exportavel: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    if (a.loja) loja(a.loja);
    const emps = (a.loja ? [a.loja] : [1, 2, 3, 4]).filter((e) => lojaDoPerfil(ctx, e));
    if (!emps.length) {
      return { titulo: 'Pedidos de compra em aberto', notas: [`O perfil ${ctx.perfil.perfil} não vê a loja ${nomeLoja(a.loja)}.`], tabelas: [] };
    }
    // Valor de compra é custo: só para quem vê margem e valores.
    const mostraValor = ctx.perfil.ver_margem && ctx.perfil.ver_faturamento;
    const h = hoje();
    const desde = somarDias(h, -a.desde_dias);

    const [resumo, itens, prazoForn] = await Promise.all([
      carregarResumo(ctx, desde, emps, a.fornecedor),
      carregarItens(ctx, desde, emps, a.fornecedor, a.produtos),
      carregarPrazoFornecedor(ctx),
    ]);

    // Previsão e atraso por item (mesma regra do situacao_item); o pedido fica com a menor previsão e o maior atraso.
    const previsoes = itens.map((it) => ({ it, p: preverPedidoCompra(it, prazoForn, PADROES.folgaDias, h) }));
    const porPedido = new Map<string, { previsao: string; fonte: string; atraso: number; itensAtrasados: number }>();
    for (const { it, p } of previsoes) {
      const k = chave(it.emp, it.fornecedor, it.pedido);
      const x = porPedido.get(k);
      if (!x) porPedido.set(k, { previsao: p.previsao, fonte: p.fonte, atraso: p.atraso, itensAtrasados: p.atraso > 0 ? 1 : 0 });
      else {
        if (p.previsao < x.previsao) { x.previsao = p.previsao; x.fonte = p.fonte; }
        x.atraso = Math.max(x.atraso, p.atraso);
        if (p.atraso > 0) x.itensAtrasados++;
      }
    }

    const busca = a.nome_fornecedor ? normalizar(a.nome_fornecedor) : null;
    const situacaoDe = (r: PedidoResumo) => (r.itensComRecebimento > 0 ? 'PARCIAL' : 'SEM RECEBIMENTO');
    const pedidos = resumo
      .filter((r) => porPedido.has(chave(r.emp, r.fornecedor, r.pedido)))
      .filter((r) => !busca || normalizar(r.nomeFornecedor).includes(busca))
      .filter((r) => a.situacao === 'todos' || (a.situacao === 'parcial') === (situacaoDe(r) === 'PARCIAL'))
      .filter((r) => !a.so_atrasados || porPedido.get(chave(r.emp, r.fornecedor, r.pedido))!.atraso > 0)
      .map((r) => {
        const pv = porPedido.get(chave(r.emp, r.fornecedor, r.pedido))!;
        return {
          r, pv,
          linha: {
            loja: nomeLoja(r.emp), pedido: r.pedido, emissao: r.emissao, idade: Math.max(0, Math.round((Date.parse(h) - Date.parse(r.emissao)) / 86_400_000)),
            fornecedor: r.fornecedor, nome_fornecedor: r.nomeFornecedor, situacao: situacaoDe(r),
            itens: `${r.itensAbertos} de ${r.itens}`,
            perc_recebido: r.valPedido > 0 ? arred((100 * r.valRecebido) / r.valPedido) : null,
            valor_pedido: arred(r.valPedido, 2), valor_aberto: arred(r.valAberto, 2),
            previsao: pv.previsao, fonte_previsao: pv.fonte, atraso: pv.atraso,
            obs: [r.bloqueado ? 'BLOQUEADO' : '', pv.itensAtrasados ? `${pv.itensAtrasados} item(ns) atrasado(s)` : ''].filter(Boolean).join(' · '),
          },
        };
      })
      .sort((x, y) => y.pv.atraso - x.pv.atraso || x.r.emissao.localeCompare(y.r.emissao));

    const escolhidos = new Set(pedidos.map((p) => chave(p.r.emp, p.r.fornecedor, p.r.pedido)));
    const nomeForn = new Map(resumo.map((r) => [r.fornecedor, r.nomeFornecedor]));

    // Resumo por fornecedor.
    const forn = new Map<number, { fornecedor: number; nome_fornecedor: string; pedidos: number; parciais: number; sem_recebimento: number;
      itens_abertos: number; valor_aberto: number; atrasados: number; maior_atraso: number; lojas: Set<string> }>();
    for (const p of pedidos) {
      const x = forn.get(p.r.fornecedor) ?? { fornecedor: p.r.fornecedor, nome_fornecedor: p.r.nomeFornecedor, pedidos: 0, parciais: 0,
        sem_recebimento: 0, itens_abertos: 0, valor_aberto: 0, atrasados: 0, maior_atraso: 0, lojas: new Set<string>() };
      x.pedidos++;
      if (p.linha.situacao === 'PARCIAL') x.parciais++; else x.sem_recebimento++;
      x.itens_abertos += p.r.itensAbertos;
      x.valor_aberto += p.r.valAberto;
      if (p.pv.atraso > 0) x.atrasados++;
      x.maior_atraso = Math.max(x.maior_atraso, p.pv.atraso);
      x.lojas.add(p.linha.loja);
      forn.set(p.r.fornecedor, x);
    }
    const linhasForn = [...forn.values()]
      .map((x) => ({ ...x, valor_aberto: arred(x.valor_aberto, 2), lojas: [...x.lojas].join(', ') }))
      .sort((x, y) => (mostraValor ? y.valor_aberto - x.valor_aberto : 0) || y.pedidos - x.pedidos);

    // Itens em aberto dos pedidos escolhidos.
    const itensEscolhidos = a.detalhar_itens ? previsoes.filter(({ it }) => escolhidos.has(chave(it.emp, it.fornecedor, it.pedido))) : [];
    const info = itensEscolhidos.length ? await carregarProdutos(ctx, itensEscolhidos.map(({ it }) => it.prod)) : new Map();
    const linhasItens = itensEscolhidos
      .map(({ it, p }) => ({
        loja: nomeLoja(it.emp), pedido: it.pedido, fornecedor: nomeForn.get(it.fornecedor) ?? String(it.fornecedor),
        prod: it.prod, nome: info.get(it.prod)?.nome ?? '', pedida: it.pedida, recebida: it.recebida, saldo: it.saldo,
        saldo_emb: it.unPorEmb && it.unPorEmb > 0 ? arred(it.saldo / it.unPorEmb, 1) : null,
        valor_saldo: it.valSaldo === null ? null : arred(it.valSaldo, 2), previsao: p.previsao, fonte_previsao: p.fonte, atraso: p.atraso,
      }))
      .sort((x, y) => y.atraso - x.atraso || x.fornecedor.localeCompare(y.fornecedor) || x.pedido - y.pedido);

    const teto = ctx.exportacao ? ctx.maxLinhas : Math.min(a.limite, ctx.maxLinhas);
    const totalAberto = pedidos.reduce((s, p) => s + p.r.valAberto, 0);
    const parciais = pedidos.filter((p) => p.linha.situacao === 'PARCIAL').length;
    const filtros = [
      a.loja ? `loja ${nomeLoja(a.loja)}` : `lojas ${emps.map(nomeLoja).join(', ')}`,
      a.fornecedor ? `fornecedor ${a.fornecedor}` : '', a.nome_fornecedor ? `fornecedor com "${a.nome_fornecedor}" no nome` : '',
      a.situacao === 'parcial' ? 'só parcialmente atendidos' : a.situacao === 'sem_recebimento' ? 'só sem recebimento' : '',
      a.so_atrasados ? 'só atrasados' : '', a.produtos?.length ? `com os produtos ${a.produtos.join(', ')}` : '',
    ].filter(Boolean).join(' · ');

    const colValor = <T extends { chave: string }>(cols: T[]) => (mostraValor ? cols : cols.filter((c) => !/valor|perc_recebido/.test(c.chave)));
    return {
      titulo: 'Pedidos de compra em aberto',
      notas: [
        `Pedidos de compra a fornecedor emitidos desde ${br(desde)} com item a receber · ${filtros}.`,
        `${pedidos.length} pedido(s): ${parciais} parcialmente atendido(s) e ${pedidos.length - parciais} sem recebimento`
          + (mostraValor ? ` · R$ ${totalAberto.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} em aberto.` : '.'),
        'PARCIAL = já chegou parte e ainda falta item; SEM RECEBIMENTO = nada chegou. Item com baixa no CISS (FLAGATENDIDO) conta como '
          + 'encerrado mesmo que tenha vindo menos. Quantidades em unidade (Saldo emb. = em embalagens do pedido).',
        'Previsão: data do item no pedido; senão emissão + prazo digitado; senão emissão + mediana real do fornecedor (12 meses); '
          + `sem histórico, emissão + ${PADROES.folgaDias} dias. Atraso = dias depois da previsão.`,
        ...(mostraValor ? ['Valores pelo preço do pedido (valor líquido do item, com descontos e acréscimos rateados).'] : []),
      ],
      tabelas: [
        {
          nome: 'Resumo por fornecedor',
          colunas: colValor([
            { chave: 'fornecedor', titulo: 'Cód.', tipo: 'texto' as const }, { chave: 'nome_fornecedor', titulo: 'Fornecedor' },
            { chave: 'pedidos', titulo: 'Pedidos', tipo: 'inteiro' as const }, { chave: 'parciais', titulo: 'Parciais', tipo: 'inteiro' as const },
            { chave: 'sem_recebimento', titulo: 'Sem receb.', tipo: 'inteiro' as const },
            { chave: 'itens_abertos', titulo: 'Itens em aberto', tipo: 'inteiro' as const },
            { chave: 'valor_aberto', titulo: 'Valor em aberto', tipo: 'moeda' as const },
            { chave: 'atrasados', titulo: 'Pedidos atrasados', tipo: 'inteiro' as const }, { chave: 'maior_atraso', titulo: 'Maior atraso (d)', tipo: 'inteiro' as const },
            { chave: 'lojas', titulo: 'Lojas' },
          ]),
          linhas: linhasForn.slice(0, teto),
          cortado: linhasForn.length > teto,
        },
        {
          nome: 'Pedidos',
          colunas: colValor([
            { chave: 'loja', titulo: 'Loja' }, { chave: 'pedido', titulo: 'Pedido', tipo: 'texto' as const },
            { chave: 'emissao', titulo: 'Emissão', tipo: 'data' as const }, { chave: 'idade', titulo: 'Idade (d)', tipo: 'inteiro' as const },
            { chave: 'nome_fornecedor', titulo: 'Fornecedor' }, { chave: 'situacao', titulo: 'Situação' },
            { chave: 'itens', titulo: 'Itens em aberto' }, { chave: 'perc_recebido', titulo: '% recebido (valor)', tipo: 'percentual' as const },
            { chave: 'valor_pedido', titulo: 'Valor do pedido', tipo: 'moeda' as const }, { chave: 'valor_aberto', titulo: 'Valor em aberto', tipo: 'moeda' as const },
            { chave: 'previsao', titulo: 'Previsão', tipo: 'data' as const }, { chave: 'fonte_previsao', titulo: 'Base da previsão' },
            { chave: 'atraso', titulo: 'Atraso (d)', tipo: 'inteiro' as const }, { chave: 'obs', titulo: 'Obs.' },
          ]),
          linhas: pedidos.map((p) => p.linha).slice(0, teto),
          cortado: pedidos.length > teto,
        },
        ...(a.detalhar_itens
          ? [{
            nome: 'Itens em aberto',
            colunas: colValor([
              { chave: 'loja', titulo: 'Loja' }, { chave: 'pedido', titulo: 'Pedido', tipo: 'texto' as const }, { chave: 'fornecedor', titulo: 'Fornecedor' },
              { chave: 'prod', titulo: 'Código', tipo: 'texto' as const }, { chave: 'nome', titulo: 'Produto' },
              { chave: 'pedida', titulo: 'Pedida', tipo: 'decimal' as const }, { chave: 'recebida', titulo: 'Recebida', tipo: 'decimal' as const },
              { chave: 'saldo', titulo: 'Saldo', tipo: 'decimal' as const }, { chave: 'saldo_emb', titulo: 'Saldo emb.', tipo: 'decimal' as const },
              { chave: 'valor_saldo', titulo: 'Valor do saldo', tipo: 'moeda' as const },
              { chave: 'previsao', titulo: 'Previsão', tipo: 'data' as const }, { chave: 'fonte_previsao', titulo: 'Base da previsão' },
              { chave: 'atraso', titulo: 'Atraso (d)', tipo: 'inteiro' as const },
            ]),
            linhas: linhasItens.slice(0, teto),
            cortado: linhasItens.length > teto,
          }]
          : []),
      ],
    };
  },
});
