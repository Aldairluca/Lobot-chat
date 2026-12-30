/**
 * Catálogo das ferramentas do Lobot para a tela Especialistas: o que cada uma mostra e as travas que o próprio
 * Lobot aplica (src/nucleo/perfis.ts, motivoBloqueio). Copiado do código do Lobot em 17/12/2026; ferramenta nova
 * no Lobot que não estiver aqui aparece na tela como "sem descrição" e pode ser liberada mesmo assim.
 *
 * respeitaMargem: esconde custo/lucro/margem quando o perfil não vê margem. Sem isso, perfil sem margem fica sem
 *   a ferramenta.
 * respeitaFaturamento: não mostra valores vendidos, ou o Lobot os esconde quando o perfil não vê faturamento. Sem
 *   isso, perfil sem faturamento fica sem a ferramenta.
 * escopoVendedor: filtra pelo vendedor do perfil. Sem isso, perfil de vendedor fica sem a ferramenta.
 * acessoTotal: só para perfil sem nenhuma restrição (todas as lojas, vê vendedores, desconto e margem, sem vendedor).
 */
export interface FerramentaCatalogo {
  nome: string;
  /** Módulo do Lobot; '*' = ferramenta de apoio que existe em todos os módulos. */
  modulo: string;
  titulo: string;
  /** O que aparece na resposta, para o admin decidir (ex.: "venda líquida, margem"). */
  mostra: string;
  respeitaMargem?: boolean;
  respeitaFaturamento?: boolean;
  escopoVendedor?: boolean;
  acessoTotal?: boolean;
}

export const MODULOS = ['vendas', 'ressuprimento', 'financeiro', 'contabil', 'fiscal'] as const;

export const LOJAS: Record<number, string> = { 1: 'Matriz', 2: 'Manoa', 3: 'CD', 4: 'Terra Nova' };

const APOIO: FerramentaCatalogo[] = [
  {
    nome: 'descrever_tabela',
    modulo: '*',
    titulo: 'Descrever tabela do CISS',
    mostra: 'estrutura das tabelas (colunas e significado), nenhum dado',
  },
  {
    nome: 'consulta_livre',
    modulo: '*',
    titulo: 'Consulta livre (SQL)',
    mostra: 'qualquer dado das tabelas liberadas do módulo',
    acessoTotal: true,
  },
];

export const CATALOGO: FerramentaCatalogo[] = [
  { nome: 'faturamento_margem', modulo: 'vendas', titulo: 'Faturamento e margem', mostra: 'venda bruta e líquida, devoluções, lucro, margem e quantidade de vendas (sem faturamento: só a quantidade de vendas/peças)', respeitaMargem: true, respeitaFaturamento: true, escopoVendedor: true },
  { nome: 'performance_vendedores', modulo: 'vendas', titulo: 'Ranking de vendedores', mostra: 'venda, lucro e margem de cada vendedor' },
  { nome: 'desconto_vendedores', modulo: 'vendas', titulo: 'Desconto por vendedor', mostra: 'preço de tabela e desconto dado por cada vendedor' },
  { nome: 'clientes_parados', modulo: 'vendas', titulo: 'Clientes que pararam de comprar', mostra: 'nome e bairro de clientes e quanto compravam (sem faturamento: sem os valores)', respeitaMargem: true, respeitaFaturamento: true, escopoVendedor: true },
  { nome: 'comparar_itens', modulo: 'vendas', titulo: 'Comparar itens entre períodos', mostra: 'venda líquida, lucro e margem por produto e o total da loja' },
  { nome: 'diagnostico_queda', modulo: 'vendas', titulo: 'Diagnóstico de queda', mostra: 'venda, margem, preço praticado e estoque de produtos em queda' },
  { nome: 'itens_que_pararam', modulo: 'vendas', titulo: 'Itens que pararam de vender', mostra: 'itens que pararam de vender, com estoque parado (sem faturamento: só quantidades; sem margem: sem custo)', respeitaMargem: true, respeitaFaturamento: true },
  { nome: 'simular_retirada_mix', modulo: 'vendas', titulo: 'Simular retirada do mix', mostra: 'venda e margem que se perde ao tirar produtos' },
  { nome: 'estoque_preco', modulo: 'vendas', titulo: 'Estoque e preço', mostra: 'saldo por loja, preço de venda e promoção', respeitaMargem: true, respeitaFaturamento: true, escopoVendedor: true },
  { nome: 'entregas_periodo', modulo: 'vendas', titulo: 'Entregas no período', mostra: 'quantidade de entregas por loja e dia', respeitaMargem: true, respeitaFaturamento: true },
  { nome: 'itens_entrega', modulo: 'vendas', titulo: 'Itens que mais vão para entrega', mostra: 'quantidade e valor vendido para entrega por produto (sem faturamento: só quantidades)', respeitaMargem: true, respeitaFaturamento: true },
  { nome: 'transferencias_cd', modulo: 'vendas', titulo: 'Transferências para o CD', mostra: 'itens e valor transferidos das lojas ao CD para entrega (sem faturamento: só quantidades)', respeitaMargem: true, respeitaFaturamento: true },
  { nome: 'sugestao_transferencia', modulo: 'ressuprimento', titulo: 'Sugestão de transferência', mostra: 'o que transferir entre lojas, com venda e estoque', respeitaMargem: true, respeitaFaturamento: true },
  { nome: 'situacao_item', modulo: 'ressuprimento', titulo: 'Situação do item', mostra: 'saldo, reservado, venda mês a mês e pedidos do item', respeitaMargem: true, respeitaFaturamento: true },
  { nome: 'pedidos_transferencia_abertos', modulo: 'ressuprimento', titulo: 'Transferências em aberto', mostra: 'pedidos de transferência ainda não recebidos', respeitaMargem: true, respeitaFaturamento: true },
  { nome: 'pedidos_compra_abertos', modulo: 'ressuprimento', titulo: 'Pedidos de compra em aberto', mostra: 'pedidos de compra a fornecedor parcialmente atendidos ou sem recebimento, por fornecedor, com atraso (sem margem/faturamento: sem os valores)', respeitaMargem: true, respeitaFaturamento: true },
  ...APOIO,
];

export interface RegraPerfil {
  modulos: string[];
  lojas: number[];
  ver_vendedores: boolean;
  ver_desconto: boolean;
  ver_margem: boolean;
  ver_faturamento: boolean;
  vendedor?: number | null;
}

/** Por que o Lobot vai bloquear a ferramenta neste perfil (null = liberada). Mesma regra do Lobot. */
export function bloqueioDoLobot(f: FerramentaCatalogo, p: RegraPerfil): string | null {
  if (f.modulo !== '*' && !p.modulos.includes(f.modulo)) return `módulo ${f.modulo} não está no perfil`;
  if (p.vendedor && !f.escopoVendedor) return 'não filtra por vendedor';
  if (!p.ver_margem && !f.respeitaMargem) return 'mostra custo/margem e o perfil não vê margem';
  if (!p.ver_faturamento && !f.respeitaFaturamento) return 'mostra faturamento e o perfil não vê faturamento';
  if (f.acessoTotal) {
    const todas = Object.keys(LOJAS).every((l) => p.lojas.includes(Number(l)));
    if (!(todas && p.ver_vendedores && p.ver_desconto && p.ver_margem && p.ver_faturamento && !p.vendedor)) return 'só para perfil sem restrição';
  }
  return null;
}
