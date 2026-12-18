import { z } from 'zod';
import { definirFerramenta, marcadores, type Coluna } from '../../../nucleo/ferramentas.js';
import { exigirVerVendedores } from '../../../nucleo/perfis.js';
import {
  COLUNAS_METRICAS, DIMENSOES, FRAGMENTOS, JUNCAO_PRODUTO, NOTA_REGRA, arred, conferirPeriodo, consultarAte, data, filtroMix, parametrosFiltroMix,
  descreverLojas, empresas, formatarData, limite, lojas, metricas,
} from '../comum.js';

export const faturamentoMargem = definirFerramenta({
  nome: 'faturamento_margem',
  titulo: 'Faturamento e margem',
  descricao:
    'Faturamento e margem das vendas num período: venda bruta, devoluções, venda líquida, lucro bruto, % de lucratividade bruta, '
    + 'lucro, margem, quantidade de vendas e ticket médio. Agrupa por empresa (loja), seção, grupo, subgrupo, marca, vendedor, '
    + 'produto ou dia, sempre com a linha de total. Os números batem com a tela "Análise Gerencial de Venda" do CISS '
    + '(margem sobre custo gerencial). Use para perguntas como "quanto vendemos", "qual a margem da seção X", '
    + '"faturamento por loja", "quais produtos mais venderam". Datas sempre explícitas.',
  parametros: {
    data_inicio: data.describe('Primeiro dia do período (AAAA-MM-DD).'),
    data_fim: data.describe('Último dia do período (AAAA-MM-DD), inclusive.'),
    agrupar_por: z.enum(DIMENSOES).default('empresa').describe('Dimensão das linhas.'),
    separar_por_empresa: z.boolean().default(false).describe('Repetir o agrupamento dentro de cada empresa (ignorado se agrupar_por=empresa).'),
    empresas,
    ...parametrosFiltroMix,
    limite: limite(100),
  },
  exportavel: true,
  escopoVendedor: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    conferirPeriodo(a.data_inicio, a.data_fim);
    const proprio = ctx.perfil.vendedor;
    if (a.agrupar_por === 'vendedor' && proprio === undefined) exigirVerVendedores(ctx.perfil);
    const ids = lojas(ctx, a.empresas);
    const dim = FRAGMENTOS[a.agrupar_por];
    const separar = a.separar_por_empresa && a.agrupar_por !== 'empresa';
    const mix = filtroMix(a);
    // Perfil de vendedor: só as vendas dele (o filtro entra no SQL, não depende da IA).
    const filtro = proprio === undefined ? mix
      : { ...mix, sql: `${mix.sql} AND E.IDVENDEDOR = ?`, parametros: [...mix.parametros, proprio] };

    const sql = ctx.sql('faturamento_margem', {
      EMPRESA: separar ? 'E.IDEMPRESA' : '0',
      DIMENSAO: dim.id,
      JUNCAO: dim.usaProduto || filtro.usaProduto ? JUNCAO_PRODUTO : '',
      FILTRO: filtro.sql,
      NOME: dim.nome ?? 'CAST(NULL AS VARCHAR(1))',
      EMPRESAS: marcadores(ids.length),
      // Sem faturamento o ranking não pode seguir o valor vendido: vai pela quantidade (peças, ou número de vendas).
      ORDEM: ctx.perfil.ver_faturamento ? 'A.VENDA_BRUTA - A.DEVOLUCOES DESC'
        : a.agrupar_por === 'produto' ? 'A.QTD_LIQUIDA DESC, A.VENDAS DESC' : 'A.VENDAS DESC',
    });
    // +1 = linha de total
    const r = await consultarAte(ctx, sql, [a.data_inicio, a.data_fim, ...ids, ...filtro.parametros], a.limite + 1);

    const linhas = r.linhas.map((l) => {
      const total = Number(l.TOTAL) === 1;
      const id = l.DIM;
      const nome = total ? 'TOTAL'
        : a.agrupar_por === 'empresa' ? ctx.dicionario.nomeEmpresa(Number(id))
        : a.agrupar_por === 'dia' ? formatarData(String(id).slice(0, 10))
        : String(l.NOME ?? (Number(id) === -1 ? '(sem cadastro)' : '')).trim();
      return {
        empresa: total || !separar ? '' : ctx.dicionario.nomeEmpresa(Number(l.EMP)),
        codigo: total || a.agrupar_por === 'dia' ? '' : id,
        nome,
        ...metricas(l as never),
        qtd_liquida: a.agrupar_por === 'produto' ? arred(Number(l.QTD_LIQUIDA), 3) : undefined,
      };
    });

    const colunas: Coluna[] = [
      ...(separar ? [{ chave: 'empresa', titulo: 'Empresa' }] : []),
      ...(a.agrupar_por === 'dia' ? [] : [{ chave: 'codigo', titulo: 'Código', tipo: 'texto' as const }]),
      { chave: 'nome', titulo: dim.titulo },
      ...(a.agrupar_por === 'produto' ? [{ chave: 'qtd_liquida', titulo: 'Qtd líquida', tipo: 'decimal' as const }] : []),
      ...COLUNAS_METRICAS,
    ];
    const notas = [
      `Período: ${formatarData(a.data_inicio)} a ${formatarData(a.data_fim)} · Empresas: ${descreverLojas(ctx, ids)}`,
      NOTA_REGRA,
    ];
    if (filtro.descricao) notas.splice(1, 0, filtro.descricao);
    if (proprio !== undefined) notas.unshift(`Somente as vendas do vendedor ${proprio}.`);
    if (a.agrupar_por !== 'empresa' && a.agrupar_por !== 'dia') {
      notas.push('"Vendas" conta os documentos que têm itens daquele grupo; o total de vendas não é a soma das linhas.');
    }
    return {
      titulo: `Faturamento e margem por ${dim.titulo.toLowerCase()}`,
      notas,
      tabelas: [{ nome: `Por ${dim.titulo.toLowerCase()}`, colunas, linhas, cortado: r.cortado }],
    };
  },
});
