import { z } from 'zod';
import { definirFerramenta, marcadores, type Coluna } from '../../../nucleo/ferramentas.js';
import { arred, consultarAte, descreverLojas, empresas, lojas } from '../comum.js';

/** "Cimento  Cauê" -> ["CIMENTO", "CAUE"] (sem acento, maiúsculas, até 5 palavras de 2+ letras). */
function termos(busca: string): string[] {
  return busca
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[%_]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2)
    .slice(0, 5);
}

export const estoquePreco = definirFerramenta({
  nome: 'estoque_preco',
  titulo: 'Estoque e preço de produto',
  descricao:
    'Procura produtos ativos pelo nome (todas as palavras precisam aparecer, ex.: "cimento caue") ou pelo código, e mostra '
    + 'o preço de varejo atual, a promoção vigente hoje (se houver) e o estoque disponível para venda em cada loja. '
    + 'Não mostra custo nem margem. Use para "tem X em estoque?", "quanto custa X para o cliente?", "em qual loja tem X?".',
  parametros: {
    busca: z.string().trim().min(2).max(80).describe('Parte do nome do produto (ex.: "cimento caue 42") ou o código.'),
    empresas,
    limite: z.number().int().min(1).max(50).default(15).describe('Quantos produtos trazer (padrão 15).'),
  },
  exportavel: true,
  escopoVendedor: true,
  respeitaMargem: true,
  respeitaFaturamento: true,
  async executar(a, ctx) {
    const ids = lojas(ctx, a.empresas);
    const palavras = termos(a.busca);
    const codigo = /^\d+$/.test(a.busca.trim()) ? Number(a.busca.trim()) : null;
    if (!palavras.length && codigo === null) {
      throw new z.ZodError([{ code: 'custom', path: ['busca'], message: 'informe pelo menos uma palavra com 2 letras ou o código', input: a.busca }]);
    }
    // Só fragmentos fixos com "?" entram no SQL; o texto do usuário vai como parâmetro.
    const porNome = palavras.map(() => 'UPPER(PP.DESCRCOMPRODUTO) LIKE ?').join(' AND ');
    const busca = [porNome ? `(${porNome})` : '', codigo !== null ? 'PG.IDSUBPRODUTO = ?' : ''].filter(Boolean).join(' OR ');
    const sql = ctx.sql('estoque_preco', { BUSCA: busca, EMPRESAS: marcadores(ids.length) });
    const r = await consultarAte(ctx, sql, [
      ...palavras.map((p) => `%${p}%`), ...(codigo !== null ? [codigo] : []), ...ids,
    ], a.limite * ids.length);

    interface Item { nome: string; precos: number[]; promos: number[]; saldo: Map<number, number> }
    const porProduto = new Map<number, Item>();
    for (const l of r.linhas) {
      const prod = Number(l.PROD);
      const p: Item = porProduto.get(prod) ?? { nome: String(l.NOME ?? '').trim(), precos: [], promos: [], saldo: new Map<number, number>() };
      if (Number(l.PRECO) > 0) p.precos.push(Number(l.PRECO));
      if (l.PROMO !== null && l.PROMO !== undefined) p.promos.push(Number(l.PROMO));
      p.saldo.set(Number(l.EMP), Number(l.SALDO ?? 0));
      porProduto.set(prod, p);
    }
    let negativos = 0;
    const linhas = [...porProduto].slice(0, a.limite).map(([prod, p]) => {
      const lojasTxt = ids.map((id) => {
        const s = p.saldo.get(id) ?? 0;
        if (s < 0) negativos++;
        return `${ctx.dicionario.nomeEmpresa(id)} ${arred(Math.max(0, s), 0)}`;
      });
      const total = ids.reduce((t, id) => t + Math.max(0, p.saldo.get(id) ?? 0), 0);
      const pmin = p.precos.length ? Math.min(...p.precos) : null;
      const pmax = p.precos.length ? Math.max(...p.precos) : null;
      return {
        codigo: prod,
        produto: p.nome,
        preco: pmax === null ? null : arred(pmax),
        obs_preco: pmin !== null && pmax !== null && pmax - pmin > 0.01 ? `varia por loja (${arred(pmin)} a ${arred(pmax)})` : '',
        promocao: p.promos.length ? arred(Math.min(...p.promos)) : null,
        estoque_total: arred(total, 0),
        estoque_lojas: lojasTxt.join(' · '),
      };
    });

    const colunas: Coluna[] = [
      { chave: 'codigo', titulo: 'Código', tipo: 'texto' },
      { chave: 'produto', titulo: 'Produto' },
      { chave: 'preco', titulo: 'Preço varejo', tipo: 'moeda' },
      { chave: 'promocao', titulo: 'Promoção hoje', tipo: 'moeda' },
      { chave: 'estoque_total', titulo: 'Estoque total', tipo: 'inteiro' },
      { chave: 'estoque_lojas', titulo: 'Estoque por loja' },
      { chave: 'obs_preco', titulo: 'Obs. preço' },
    ];
    const notas = [
      `Busca: "${a.busca}" · Empresas: ${descreverLojas(ctx, ids)}. Só produtos ativos.`,
      'Estoque = saldo de hoje nos locais disponíveis para venda. Preço = varejo atual da política de preço; promoção = promoção da gestão vigente hoje (muitas são só à vista).',
    ];
    if (negativos) notas.push('Saldo negativo no CISS aparece como 0 (há pendência de lançamento na loja).');
    if (!linhas.length) notas.push('Nenhum produto encontrado. Tente menos palavras ou outra grafia.');
    return {
      titulo: 'Estoque e preço',
      notas,
      tabelas: [{ nome: 'Produtos', colunas, linhas, cortado: r.cortado || porProduto.size > a.limite }],
    };
  },
});
