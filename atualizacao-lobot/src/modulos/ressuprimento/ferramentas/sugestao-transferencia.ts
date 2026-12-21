import { z } from 'zod';
import { definirFerramenta, type Coluna } from '../../../nucleo/ferramentas.js';
import { exigirLojaDoPerfil, loja, nomeLoja, parametroLoja } from '../comum.js';
import { PADROES, sugerirTransferencias } from '../motor.js';

export const COLUNAS_SUGESTAO: Coluna[] = [
  { chave: 'rota', titulo: 'Rota' },
  { chave: 'prod', titulo: 'Código', tipo: 'texto' },
  { chave: 'nome', titulo: 'Produto' },
  { chave: 'vendaDestino', titulo: 'Venda no destino por mês' },
  { chave: 'demandaMes', titulo: 'Demanda/mês', tipo: 'decimal' },
  { chave: 'disponivel', titulo: 'Disponível destino', tipo: 'decimal' },
  { chave: 'reservado', titulo: 'Reservado destino', tipo: 'decimal' },
  { chave: 'aCaminho', titulo: 'A caminho', tipo: 'decimal' },
  { chave: 'coberturaAtual', titulo: 'Cobertura atual (d)', tipo: 'inteiro' },
  { chave: 'sugerido', titulo: 'SUGERIDO', tipo: 'decimal' },
  { chave: 'coberturaDepois', titulo: 'Cobertura depois (d)', tipo: 'inteiro' },
  { chave: 'origemDisponivel', titulo: 'Disponível origem', tipo: 'decimal' },
  { chave: 'origemVenda', titulo: 'Venda na origem por mês' },
  { chave: 'origemDemandaMes', titulo: 'Demanda origem/mês', tipo: 'decimal' },
  { chave: 'origemCobertura', titulo: 'Cobertura origem (d)', tipo: 'inteiro' },
  { chave: 'origemCede', titulo: 'Origem pode ceder', tipo: 'decimal' },
  { chave: 'prazoRota', titulo: 'Prazo rota (d)', tipo: 'inteiro' },
  { chave: 'unPorEmb', titulo: 'Emb. compra (un)', tipo: 'decimal' },
  { chave: 'pedidoCompra', titulo: 'Pedido de compra' },
  { chave: 'avisos', titulo: 'Avisos' },
];

export const parametrosSugestao = {
  loja_destino: parametroLoja.describe('Loja que vai RECEBER: 1 Matriz, 2 Manoa, 3 CD, 4 Terra Nova.'),
  origens: z.array(parametroLoja).min(1).max(3).optional()
    .describe('Lojas que podem ceder. Vazio = todas menos o destino (a Terra Nova só cede se terra_nova_cede = true ou se estiver aqui).'),
  meta_dias: z.number().int().min(7).max(120).default(PADROES.metaDias).describe('Cobertura alvo no destino, em dias de projeção (padrão 30).'),
  minimo_exposicao: z.number().int().min(0).max(20).default(PADROES.minimoExposicao).describe('Mínimo de exposição em unidades (padrão 1).'),
  dias_excesso_origem: z.number().int().min(15).max(180).default(PADROES.diasExcessoOrigem).describe('A origem só cede o que passa desta cobertura da própria venda (padrão 45 dias).'),
  dias_minimos_origem: z.number().int().min(0).max(90).default(PADROES.diasMinimosOrigem).describe('Item que chegou na origem há menos destes dias não sai (padrão 30).'),
  dias_parado: z.number().int().min(1).max(60).default(PADROES.diasParado).describe('Pedido de transferência/R/G aberto há mais destes dias é "parado": continua contando como já solicitado, e a linha manda cobrar (padrão 7).'),
  folga_dias: z.number().int().min(0).max(30).default(PADROES.folgaDias).describe('Folga sobre a previsão do pedido de compra (padrão 3 dias).'),
  terra_nova_cede: z.boolean().default(false).describe('Permite a Terra Nova ceder (padrão não; ela aparece como aviso quando é opção).'),
  incluir_granel_piso: z.boolean().default(false).describe('Inclui granel (areia, seixo, brita, rachão, tijolo) e piso (padrão não).'),
  produtos: z.array(z.number().int().positive()).min(1).max(200).optional().describe('Só estes códigos (IDSUBPRODUTO). Vazio = a loja inteira.'),
  limite: z.number().int().min(1).max(500).default(100).describe('Linhas de sugestão a mostrar (padrão 100; use exportar para todas).'),
};

export const sugestaoTransferencia = definirFerramenta({
  nome: 'sugestao_transferencia',
  titulo: 'Sugestão de transferência entre lojas',
  descricao:
    'Sugere o que transferir para uma loja (só distribuição entre lojas; nunca compra a fornecedor). Para cada item: venda '
    + 'mês a mês no destino e na origem (sem os dias de ruptura, média ponderada recente, pico isolado amortecido), disponível '
    + '(saldo − reservado) e transferências já a caminho, meta de cobertura (30 dias + prazo real da rota), pedido de compra '
    + 'para o destino (não transfere se ele chega antes; senão sugere a "ponte"; atrasado = sugere e avisa), origem que cede '
    + '(CD primeiro, depois a de maior sobra acima de 45 dias da própria venda). Cada linha traz avisos com o porquê. '
    + 'Listas à parte: pedidos parados, pedidos de compra atrasados, "não transferir", Terra Nova como opção, necessidade '
    + 'sem origem e inativos com estoque.',
  parametros: parametrosSugestao,
  exportavel: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    const destino = loja(a.loja_destino).emp;
    exigirLojaDoPerfil(ctx, destino);
    a.origens?.forEach((o) => loja(o));
    const r = await sugerirTransferencias(ctx, {
      lojaDestino: destino, origens: a.origens, produtos: a.produtos, metaDias: a.meta_dias, minimoExposicao: a.minimo_exposicao,
      diasExcessoOrigem: a.dias_excesso_origem, diasMinimosOrigem: a.dias_minimos_origem, diasParado: a.dias_parado,
      folgaDias: a.folga_dias, terraNovaCede: a.terra_nova_cede, incluirGranelPiso: a.incluir_granel_piso,
    });
    const teto = ctx.exportacao ? ctx.maxLinhas : Math.min(a.limite, ctx.maxLinhas);
    const porRota = new Map<string, { itens: number; unidades: number }>();
    for (const l of r.linhas) {
      const x = porRota.get(l.rota) ?? { itens: 0, unidades: 0 };
      x.itens++; x.unidades += l.sugerido; porRota.set(l.rota, x);
    }
    const t = (nome: string, colunas: Coluna[], linhas: Record<string, unknown>[]) => ({
      nome, colunas, linhas: linhas.slice(0, teto), cortado: linhas.length > teto,
    });
    return {
      titulo: `Sugestão de transferência para ${nomeLoja(destino)}`,
      notas: [
        ...r.notas,
        `Parâmetros: meta ${a.meta_dias} d + prazo real da rota; mínimo de exposição ${a.minimo_exposicao} un; origem cede acima de ${a.dias_excesso_origem} d da própria venda; `
          + `item há menos de ${a.dias_minimos_origem} d na origem não sai; pedido de transferência aberto (qualquer idade, inclusive R/G pendente) conta como já solicitado e, parado há mais de ${a.dias_parado} d, vira aviso de cobrança; folga do pedido de compra ${a.folga_dias} d; `
          + `Terra Nova ${a.terra_nova_cede ? 'cede' : 'não cede (só aviso)'}; granel/piso ${a.incluir_granel_piso ? 'incluídos' : 'fora'}.`,
        'Venda por mês: r = ruptura (mês desconsiderado), ^ = pico amortecido, c = pico do último mês confirmado pelo mês atual (mantido), p = mês com promoção; o mês atual é parcial e não entra na média. A demanda nunca passa do maior mês observado, exceto com tendência de alta confirmada. '
          + 'Disponível = saldo − reservado (o pedido de transferência já reserva na origem). Quantidades em unidade; a embalagem de compra é só informação.',
        `Por rota: ${[...porRota].map(([k, v]) => `${k}: ${v.itens} itens, ${v.unidades} un`).join(' · ') || 'nenhuma sugestão'}.`,
        'A decisão é de quem transfere: confira os avisos de cada linha e as listas abaixo.',
      ],
      tabelas: [
        t('Sugestão', COLUNAS_SUGESTAO, r.linhas as unknown as Record<string, unknown>[]),
        t('Pedidos de transferência parados: COBRAR (contam como já solicitados; por prioridade e valor)', [
          { chave: 'prioridade', titulo: 'Prioridade' }, { chave: 'situacao', titulo: 'Situação' },
          { chave: 'origem', titulo: 'Origem' }, { chave: 'pedido', titulo: 'Pedido', tipo: 'texto' }, { chave: 'rg', titulo: 'R/G', tipo: 'texto' },
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'nome', titulo: 'Produto' }, { chave: 'qtd', titulo: 'Qtd', tipo: 'decimal' },
          { chave: 'valor', titulo: 'Valor (custo gerencial)', tipo: 'moeda' },
          { chave: 'etapa', titulo: 'Etapa' }, { chave: 'data', titulo: 'Data', tipo: 'data' }, { chave: 'idade', titulo: 'Idade (d)', tipo: 'inteiro' },
          { chave: 'naEtapa', titulo: 'Na etapa há (d)', tipo: 'inteiro' },
          { chave: 'disponivel', titulo: 'Disponível destino', tipo: 'decimal' }, { chave: 'cobertura', titulo: 'Cobertura destino (d)', tipo: 'inteiro' },
        ], r.listas.parados),
        t('Itens com pedido de compra atrasado (para o destino)', [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'nome', titulo: 'Produto' }, { chave: 'pedido', titulo: 'Pedido', tipo: 'texto' },
          { chave: 'fornecedor', titulo: 'Fornecedor' }, { chave: 'emissao', titulo: 'Emissão', tipo: 'data' }, { chave: 'previsao', titulo: 'Previsão', tipo: 'data' },
          { chave: 'fonte', titulo: 'Origem da previsão' }, { chave: 'atraso', titulo: 'Atraso (d)', tipo: 'inteiro' }, { chave: 'saldo', titulo: 'Saldo (un)', tipo: 'decimal' },
        ], r.listas.pcAtrasados),
        t('Não transferir: pedido de compra resolve', [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'nome', titulo: 'Produto' }, { chave: 'pedido', titulo: 'Pedido de compra' },
          { chave: 'cobertura', titulo: 'Cobertura atual (d)', tipo: 'inteiro' }, { chave: 'chegada', titulo: 'Chega em (d, com folga)', tipo: 'inteiro' },
          { chave: 'necessidade', titulo: 'Necessidade sem o PC', tipo: 'decimal' }, { chave: 'motivo', titulo: 'Motivo' },
        ], r.listas.naoTransferir),
        t('Terra Nova como opção (só quando as outras origens não cobrem; por padrão não cede)', [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'nome', titulo: 'Produto' }, { chave: 'motivo', titulo: 'Por quê' },
          { chave: 'disponivel', titulo: 'Disponível TN', tipo: 'decimal' }, { chave: 'venda', titulo: 'Venda TN por mês' },
          { chave: 'demanda', titulo: 'Demanda TN/mês', tipo: 'decimal' }, { chave: 'cobertura', titulo: 'Cobertura TN (d)', tipo: 'inteiro' },
          { chave: 'sobra', titulo: 'Sobra TN', tipo: 'decimal' }, { chave: 'necessidade', titulo: 'Falta cobrir', tipo: 'decimal' },
        ], r.listas.terraNova),
        t('Necessidade sem origem com sobra', [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'nome', titulo: 'Produto' }, { chave: 'necessidade', titulo: 'Necessidade', tipo: 'decimal' },
          { chave: 'disponivel', titulo: 'Disponível destino', tipo: 'decimal' }, { chave: 'demanda', titulo: 'Demanda/mês', tipo: 'decimal' },
          { chave: 'origens', titulo: 'Situação nas outras lojas' }, { chave: 'avisos', titulo: 'Avisos' },
        ], r.listas.semOrigem),
        t('Vende no destino sem ter estoque lá nos últimos 6 meses (entrega pelo CD; sem sugestão)', [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'nome', titulo: 'Produto' },
          { chave: 'venda', titulo: 'Venda no destino por mês' }, { chave: 'total', titulo: 'Total 6 meses', tipo: 'decimal' },
        ], r.listas.semEstoqueNaLoja),
        t('Inativos / fora de linha com estoque no destino (sem reposição)', [
          { chave: 'prod', titulo: 'Código', tipo: 'texto' }, { chave: 'nome', titulo: 'Produto' },
          { chave: 'saldo', titulo: 'Saldo', tipo: 'decimal' }, { chave: 'ultimaVenda', titulo: 'Última venda', tipo: 'data' },
          { chave: 'inativado', titulo: 'Inativado em', tipo: 'data' }, { chave: 'situacao', titulo: 'Situação' },
        ], r.listas.inativos),
      ],
    };
  },
});

