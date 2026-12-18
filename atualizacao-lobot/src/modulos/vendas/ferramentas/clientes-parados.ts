import { z } from 'zod';
import { definirFerramenta, marcadores, type Coluna } from '../../../nucleo/ferramentas.js';
import { exigirVerVendedores } from '../../../nucleo/perfis.js';
import { arred, consultarAte, data, descreverLojas, empresas, formatarData, lojas } from '../comum.js';

/** Hoje no fuso da Lobato (AAAA-MM-DD). */
function hojeManaus(): string {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Manaus' });
}

/** Data AAAA-MM-DD menos N meses (dia seguinte, para a janela fechar em N meses exatos). */
function inicioDaJanela(base: string, meses: number): string {
  const d = new Date(`${base}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - meses);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** Tira do nome do cadastro números que parecem CPF/CNPJ (11 ou 14 dígitos, com ou sem pontuação). */
function semDocumento(nome: unknown): string {
  return String(nome ?? '')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '')
    .replace(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export const clientesParados = definirFerramenta({
  nome: 'clientes_parados',
  titulo: 'Clientes que pararam de comprar',
  descricao:
    'Lista os clientes que compravam com frequência no histórico (padrão: últimos 12 meses) e pararam de comprar, '
    + 'com o vendedor principal de cada um (quem mais vendeu para ele e a parte dele), a loja principal, quantas compras e '
    + 'em quantos meses, o valor comprado, o intervalo médio entre compras, a última compra e há quantos dias está parado. '
    + '"Parado" = sem comprar há pelo menos dias_minimos E há mais de fator_intervalo × o intervalo médio dele. '
    + 'Ordena pelo valor comprado no histórico (o que mais pesa primeiro) e traz o "valor em risco por mês". '
    + 'Com mostrar_itens (padrão), mostra os 3 produtos que o cliente mais comprava e o saldo atual em estoque. '
    + 'Use vendedores para a carteira de um vendedor. Cadastros genéricos (CONSUMIDOR FINAL) ficam de fora; '
    + 'nenhum dado de contato é mostrado e números de CPF/CNPJ são retirados do nome.',
  parametros: {
    data_base: data.optional().describe('Dia de referência (AAAA-MM-DD). Vazio = hoje.'),
    meses_historico: z.number().int().min(3).max(24).default(12).describe('Tamanho do histórico em meses (padrão 12).'),
    compras_minimas: z.number().int().min(2).max(200).default(4).describe('Mínimo de compras no histórico para ser "frequente" (padrão 4).'),
    meses_minimos: z.number().int().min(1).max(24).default(3).describe('Mínimo de meses diferentes com compra (padrão 3).'),
    valor_minimo: z.number().min(0).default(1000).describe('Valor líquido mínimo comprado no histórico, em R$ (padrão 1.000).'),
    dias_minimos: z.number().int().min(7).max(365).default(30).describe('Mínimo de dias sem comprar para contar como parado (padrão 30).'),
    fator_intervalo: z.number().min(1).max(10).default(2).describe('Parado se o tempo sem comprar passar deste múltiplo do intervalo médio (padrão 2).'),
    vendedores: z.array(z.number().int()).min(1).max(50).optional().describe('Só clientes cujo vendedor principal é um destes códigos.'),
    empresas,
    mostrar_itens: z.boolean().default(true).describe('Mostrar os 3 produtos que o cliente mais comprava e o saldo atual.'),
    limite: z.number().int().min(1).max(500).default(30).describe('Quantos clientes trazer (padrão 30).'),
  },
  exportavel: true,
  escopoVendedor: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    const proprio = ctx.perfil.vendedor;
    if (proprio === undefined) exigirVerVendedores(ctx.perfil);
    if (a.meses_minimos > a.meses_historico) {
      throw new z.ZodError([{ code: 'custom', path: ['meses_minimos'], message: 'não pode ser maior que meses_historico', input: a.meses_minimos }]);
    }
    const base = a.data_base ?? hojeManaus();
    const ini = inicioDaJanela(base, a.meses_historico);
    const ids = lojas(ctx, a.empresas);
    // Perfil de vendedor: sempre e só a carteira dele, seja o que for pedido.
    const vend = proprio !== undefined ? [proprio] : a.vendedores ?? [];
    const sql = ctx.sql('clientes_parados', {
      EMPRESAS: marcadores(ids.length),
      FILTRO_VENDEDOR: vend.length ? `AND V.VEND IN (${marcadores(vend.length)})` : '',
    });
    const r = await consultarAte(ctx, sql, [
      ini, base, ...ids, base, a.compras_minimas, a.meses_minimos, a.valor_minimo, a.dias_minimos, a.fator_intervalo, ...vend,
    ], a.limite);

    const linhas = r.linhas.map((l) => {
      const valor = Number(l.VALOR);
      const vendCod = Number(l.VEND);
      return {
        codigo: l.CLI,
        cliente: semDocumento(l.NOME_CLIENTE),
        bairro: String(l.BAIRRO ?? '').trim(),
        vendedor: vendCod === -1 ? '(sem vendedor)' : `${String(l.NOME_VENDEDOR ?? '').trim()} (${vendCod})`,
        parte_vendedor: valor > 0 ? arred((Number(l.VALOR_VEND) * 100) / valor) : null,
        loja: l.LOJA === null ? '' : ctx.dicionario.nomeEmpresa(Number(l.LOJA)),
        compras: Number(l.COMPRAS),
        meses: Number(l.MESES),
        valor_historico: arred(valor),
        valor_risco_mes: arred(valor / a.meses_historico),
        intervalo_dias: l.INTERVALO === null ? null : arred(Number(l.INTERVALO), 1),
        ultima_compra: l.ULTIMA,
        dias_parado: Number(l.DIAS_PARADO),
        itens: '',
      };
    });

    if (a.mostrar_itens && linhas.length) {
      const clientes = linhas.map((l) => Number(l.codigo));
      const sqlItens = ctx.sql('clientes_parados_itens', { CLIENTES: marcadores(clientes.length), EMPRESAS: marcadores(ids.length) });
      const it = await ctx.consultar(sqlItens, [ini, base, ...clientes, ...ids, ...ids]);
      const porCliente = new Map<number, string[]>();
      for (const x of it.linhas) {
        const saldo = x.SALDO === null ? 0 : Number(x.SALDO);
        const texto = `${String(x.NOME ?? '').trim()} (${saldo > 0 ? `estoque ${arred(saldo, 0)}` : 'SEM ESTOQUE'})`;
        porCliente.set(Number(x.CLI), [...(porCliente.get(Number(x.CLI)) ?? []), texto]);
      }
      for (const l of linhas) l.itens = (porCliente.get(Number(l.codigo)) ?? []).join('; ');
    }

    const colunas: Coluna[] = [
      { chave: 'codigo', titulo: 'Código', tipo: 'texto' },
      { chave: 'cliente', titulo: 'Cliente' },
      { chave: 'vendedor', titulo: 'Vendedor principal' },
      { chave: 'parte_vendedor', titulo: '% com o vendedor', tipo: 'percentual' },
      { chave: 'loja', titulo: 'Loja principal' },
      { chave: 'ultima_compra', titulo: 'Última compra', tipo: 'data' },
      { chave: 'dias_parado', titulo: 'Dias parado', tipo: 'inteiro' },
      { chave: 'intervalo_dias', titulo: 'Comprava a cada (dias)', tipo: 'decimal' },
      { chave: 'compras', titulo: 'Compras', tipo: 'inteiro' },
      { chave: 'meses', titulo: 'Meses com compra', tipo: 'inteiro' },
      { chave: 'valor_historico', titulo: `Valor ${a.meses_historico}m`, tipo: 'moeda' },
      { chave: 'valor_risco_mes', titulo: 'Valor em risco/mês', tipo: 'moeda' },
      { chave: 'bairro', titulo: 'Bairro' },
      ...(a.mostrar_itens ? [{ chave: 'itens', titulo: 'Mais comprava (estoque hoje)' }] : []),
    ];
    const totalRisco = linhas.reduce((s, l) => s + l.valor_risco_mes, 0);
    const notas = [
      `Histórico de ${formatarData(ini)} a ${formatarData(base)} (${a.meses_historico} meses). Empresas: ${descreverLojas(ctx, ids)}.`,
      `Frequente = ${a.compras_minimas}+ compras em ${a.meses_minimos}+ meses diferentes e R$ ${a.valor_minimo} ou mais. `
        + `Parado = ${a.dias_minimos}+ dias sem comprar e mais de ${a.fator_intervalo}× o intervalo médio dele.`,
      `Valor em risco/mês = valor do histórico ÷ ${a.meses_historico}. Soma dos ${linhas.length} listados: R$ ${arred(totalRisco).toLocaleString('pt-BR', { minimumFractionDigits: 2 })} por mês.`,
      '"% com o vendedor" baixo = cliente atendido por vários vendedores.',
    ];
    if (vend.length) notas.push(`Só a carteira do(s) vendedor(es): ${vend.join(', ')}.`);
    return {
      titulo: 'Clientes que pararam de comprar',
      notas,
      tabelas: [{ nome: 'Clientes', colunas, linhas, cortado: r.cortado }],
    };
  },
});
