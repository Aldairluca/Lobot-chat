/**
 * Leitura e gravação do config/perfis.yaml do Lobot (em LOBOT_DIR), para a tela de usuários.
 *
 * O chat mexe nas listas `usuarios` e cria/apaga os perfis que vêm dos MODELOS abaixo (gestor de cada loja,
 * logística, vendedor individual): o perfil é criado quando entra a primeira pessoa e apagado quando sai a
 * última, porque o Lobot não aceita perfil sem usuário. Os outros perfis (admin e os feitos à mão) só têm a lista
 * de usuários alterada. A gravação mantém comentários e estilo, guarda uma cópia em perfis.yaml.bak e confere as
 * regras do Lobot antes de salvar: um arquivo inválido faria o Lobot não abrir para ninguém.
 */
import 'server-only';
import { copyFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isMap, isScalar, isSeq, parseDocument, type Document, type YAMLMap, type YAMLSeq } from 'yaml';

export interface PerfilResumo {
  perfil: string;
  especialista: string | null;
  usuarios: string[];
  /** Módulos do Lobot liberados (vendas, financeiro, ressuprimento...). */
  modulos: string[];
}

/** Perfil que pode abrir a tela de usuários. */
export const PERFIL_ADMIN = 'admin';

/** Perfis usados pelos testes do Lobot (scripts/testar-perfis.ts): ficam fora da tela. */
const ehPerfilDeTeste = (nome: string) => nome.startsWith('teste-');

type Modelo = Record<string, string | number | boolean | (string | number)[]>;

/**
 * Gerente de loja: só a operação da loja dele (estoque, preço, transferências, entregas).
 * NÃO vê faturamento, margem nem totais de venda da loja (faturamento_margem, comparar_itens, diagnostico_queda,
 * simular_retirada_mix ficam fora), nem ranking e descontos da equipe, nem clientes (clientes_parados fora).
 * itens_que_pararam foi liberado pela diretoria, mas o Lobot o bloqueia em perfil sem margem (ainda não esconde
 * custo/margem); entra aqui quando o Lobot passar a esconder.
 * Decisão da diretoria em 16/12/2026.
 */
function gestor(perfil: string, loja: number, especialista: string): Modelo {
  return {
    perfil,
    especialista,
    instrucoes:
      'Foque na operação da loja: estoque, ruptura, transferências do CD e entregas. Não informe faturamento, margem, '
      + 'lucro nem totais de venda da loja, nem números por vendedor, e não mostre nomes ou dados de clientes; se pedirem, '
      + 'explique que o perfil não tem acesso.',
    modulos: ['vendas', 'ressuprimento'],
    lojas: [loja],
    ver_vendedores: false,
    ver_desconto: false,
    ver_margem: false,
    ferramentas: [
      'estoque_preco',
      'situacao_item',
      'sugestao_transferencia',
      'pedidos_transferencia_abertos',
      'transferencias_cd',
      'entregas_periodo',
      'itens_entrega',
    ],
  };
}

/**
 * Modelos dos perfis que a tela cria sozinha. Copiados dos MODELOS comentados no fim do perfis.yaml do Lobot
 * (o "exportar" saiu da logística e de compras porque o chat não gera planilha).
 */
export const MODELOS: Record<string, Modelo> = {
  'gestor-matriz': gestor('gestor-matriz', 1, 'Analista da loja Matriz'),
  'gestor-manoa': gestor('gestor-manoa', 2, 'Analista da loja Manoa'),
  'gestor-cd': gestor('gestor-cd', 3, 'Analista do CD'),
  'gestor-terra-nova': gestor('gestor-terra-nova', 4, 'Analista da loja Terra Nova'),
  logistica: {
    perfil: 'logistica',
    especialista: 'Analista de logística',
    instrucoes:
      'Foque em prazo, carga, ruptura e transferência; aponte pedidos parados e o que precisa sair hoje.',
    modulos: ['vendas', 'ressuprimento'],
    lojas: [1, 2, 3, 4],
    ver_vendedores: false,
    ver_desconto: false,
    ver_margem: false,
    ferramentas: [
      'entregas_periodo',
      'itens_entrega',
      'transferencias_cd',
      'estoque_preco',
      'sugestao_transferencia',
      'situacao_item',
      'pedidos_transferencia_abertos',
    ],
  },
  financeiro: {
    perfil: 'financeiro',
    especialista: 'Analista financeiro',
    instrucoes: 'Seja preciso com valores e datas de vencimento; diga sempre o período e o critério usado.',
    modulos: ['financeiro'],
    lojas: [1, 2, 3, 4],
    ver_vendedores: true,
    ver_desconto: true,
  },
  compras: {
    perfil: 'compras',
    especialista: 'Analista de compras',
    instrucoes:
      'Foque em giro, cobertura, ruptura e pedidos de compra atrasados; diga o que comprar, o que segurar e o que liquidar, sempre com os números.',
    modulos: ['vendas', 'ressuprimento'],
    lojas: [1, 2, 3, 4],
    ver_vendedores: false,
    ver_desconto: false,
    ver_margem: true,
    ferramentas: [
      'faturamento_margem',
      'comparar_itens',
      'itens_que_pararam',
      'diagnostico_queda',
      'simular_retirada_mix',
      'estoque_preco',
      'situacao_item',
      'sugestao_transferencia',
      'pedidos_transferencia_abertos',
    ],
  },
};

export const ESPECIALISTA_VENDEDOR = 'Assistente de vendas';
const VENDEDOR = /^vendedor-(\d+)$/;

/** Nome do perfil individual de um vendedor. */
export const perfilDoVendedor = (codigo: number) => `vendedor-${codigo}`;

/** Vendedor: só as próprias vendas (sem margem), a própria carteira de clientes parados e estoque/preço. */
function modeloVendedor(codigo: number): Modelo {
  return {
    perfil: perfilDoVendedor(codigo),
    especialista: ESPECIALISTA_VENDEDOR,
    instrucoes:
      'Fale como um colega de equipe, direto e prático. Ajude a vender, sugira abordagens para clientes parados e confira estoque e preço antes de prometer ao cliente.',
    vendedor: codigo,
    modulos: ['vendas'],
    lojas: [1, 2, 3, 4],
    ver_vendedores: false,
    ver_desconto: false,
    ver_margem: false,
    ferramentas: ['faturamento_margem', 'clientes_parados', 'estoque_preco'],
  };
}

function modeloDe(perfil: string): Modelo | null {
  const v = perfil.match(VENDEDOR);
  if (v) return modeloVendedor(Number(v[1]));
  return MODELOS[perfil] ?? null;
}

function arquivo(): string {
  const dir = process.env.LOBOT_DIR;
  if (!dir) throw new Error('LOBOT_DIR não está definido no .env.local do lobot-chat.');
  return path.join(dir, 'config', 'perfis.yaml');
}

function abrir(): Document {
  const doc = parseDocument(readFileSync(arquivo(), 'utf8'));
  if (doc.errors.length) throw new Error(`perfis.yaml com erro: ${doc.errors[0].message}`);
  if (!isSeq(doc.contents)) throw new Error('perfis.yaml não é uma lista de perfis.');
  return doc;
}

const raiz = (doc: Document) => doc.contents as YAMLSeq;
const itens = (doc: Document) => raiz(doc).items.filter(isMap);

function textoDe(v: unknown): string | null {
  const x = isScalar(v) ? v.value : v;
  return typeof x === 'string' && x.trim() ? x.trim() : null;
}

const nomeDe = (item: YAMLMap) => textoDe(item.get('perfil', true));

function usuariosDe(item: YAMLMap): YAMLSeq | null {
  const u = item.get('usuarios', true);
  return isSeq(u) ? u : null;
}

function listar(doc: Document): PerfilResumo[] {
  return itens(doc).map((item) => ({
    perfil: nomeDe(item) ?? '',
    especialista: textoDe(item.get('especialista', true)),
    usuarios: (usuariosDe(item)?.items ?? []).map((u) => textoDe(u) ?? '').filter(Boolean),
    modulos: (() => {
      const m = item.get('modulos', true);
      return isSeq(m) ? m.items.map((x) => textoDe(x) ?? '').filter(Boolean) : [];
    })(),
  }));
}

/** Todos os perfis do arquivo (inclusive os de teste). */
export function lerPerfis(): PerfilResumo[] {
  return listar(abrir());
}

/** Perfis que aparecem na tela de usuários (sem os de teste). */
export function perfisDaTela(): PerfilResumo[] {
  return lerPerfis().filter((p) => p.perfil && !ehPerfilDeTeste(p.perfil));
}

/** Perfis que a tela oferece para escolher: os do arquivo (menos os individuais de vendedor) e os modelos. */
export function perfisParaEscolher(): { perfil: string; especialista: string | null }[] {
  const lista = perfisDaTela()
    .filter((p) => !VENDEDOR.test(p.perfil))
    .map(({ perfil, especialista }) => ({ perfil, especialista }));
  for (const m of Object.values(MODELOS)) {
    if (!lista.some((p) => p.perfil === m.perfil)) lista.push({ perfil: String(m.perfil), especialista: String(m.especialista) });
  }
  return lista;
}

/** Nome do perfil do usuário, ou null se ele não está em nenhum. */
export function perfilDe(email: string, perfis = lerPerfis()): string | null {
  const e = email.trim().toLowerCase();
  return perfis.find((p) => p.usuarios.some((u) => u.toLowerCase() === e))?.perfil ?? null;
}

/** Módulos do perfil do usuário, ou null se ele não está em nenhum perfil (ou o arquivo não pôde ser lido). */
export function modulosDe(email: string): string[] | null {
  try {
    const e = email.trim().toLowerCase();
    return lerPerfis().find((p) => p.usuarios.some((u) => u.toLowerCase() === e))?.modulos ?? null;
  } catch {
    return null;
  }
}

export function ehAdmin(email: string): boolean {
  try {
    return perfilDe(email) === PERFIL_ADMIN;
  } catch {
    return false;
  }
}

/**
 * Coloca o e-mail no perfil indicado (tirando de qualquer outro), ou tira de todos com perfil = null.
 * Perfil de modelo que ainda não existe é criado; perfil de modelo que fica vazio é apagado. Perfil feito à
 * mão não pode ficar vazio (o Lobot pararia de abrir para todos): aí a mudança é recusada.
 */
export function definirPerfil(email: string, perfil: string | null): void {
  const e = email.trim().toLowerCase();
  const doc = abrir();

  if (perfil !== null && ehPerfilDeTeste(perfil)) throw new Error('Perfis de teste não podem ser usados pela tela.');
  if (perfil !== null && !itens(doc).some((i) => nomeDe(i) === perfil) && !modeloDe(perfil)) {
    throw new Error(`O perfil "${perfil}" não existe no perfis.yaml.`);
  }

  // Tira o e-mail dos outros perfis.
  for (const item of itens(doc)) {
    const nome = nomeDe(item);
    const seq = usuariosDe(item);
    if (!seq || nome === perfil) continue;
    const antes = seq.items.length;
    seq.items = seq.items.filter((u) => (textoDe(u) ?? '').toLowerCase() !== e);
    if (seq.items.length > 0 || antes === 0) continue;
    if (nome && modeloDe(nome)) {
      raiz(doc).items.splice(raiz(doc).items.indexOf(item), 1);
    } else {
      throw new Error(
        `O perfil "${nome}" ficaria sem nenhum usuário, e o Lobot não aceita isso. `
          + 'Coloque outra pessoa nele antes, ou apague o perfil no perfis.yaml.',
      );
    }
  }

  // Coloca no perfil escolhido, criando a partir do modelo se ainda não existe.
  if (perfil !== null) {
    let item = itens(doc).find((i) => nomeDe(i) === perfil);
    if (!item) {
      item = noDoModelo(doc, modeloDe(perfil)!, [e]);
      item.spaceBefore = true;
      item.commentBefore = ' Criado pela tela de usuários do Lobot Chat.';
      raiz(doc).items.push(item);
    } else {
      const seq = usuariosDe(item);
      if (!seq) throw new Error(`O perfil "${perfil}" não tem a lista usuarios no perfis.yaml.`);
      if (!seq.items.some((u) => (textoDe(u) ?? '').toLowerCase() === e)) seq.add(doc.createNode(e));
    }
  }

  // Confere as regras do Lobot: ninguém em dois perfis, nenhum perfil sem usuário.
  const vistos = new Set<string>();
  for (const p of listar(doc)) {
    if (!p.usuarios.length) throw new Error(`O perfil "${p.perfil}" ficaria sem nenhum usuário.`);
    for (const u of p.usuarios) {
      const k = u.toLowerCase();
      if (vistos.has(k)) throw new Error(`O usuário ${u} ficaria em mais de um perfil.`);
      vistos.add(k);
    }
  }

  gravar(doc);
}

/** Nó YAML de um perfil a partir do modelo, na ordem perfil, especialista, instrucoes, usuarios, resto. */
function noDoModelo(doc: Document, modelo: Modelo, usuarios: unknown[]): YAMLMap {
  const { perfil, especialista, instrucoes, ...resto } = modelo;
  const item = doc.createNode({ perfil, especialista, instrucoes, usuarios: [], ...resto }) as YAMLMap;
  for (const par of item.items) if (isSeq(par.value)) par.value.flow = true;
  const seq = usuariosDe(item)!;
  for (const u of usuarios) seq.add(u);
  return item;
}

function gravar(doc: Document): void {
  const destino = arquivo();
  const temp = `${destino}.tmp`;
  copyFileSync(destino, `${destino}.bak`);
  // Mesmo estilo do arquivo escrito à mão: [a, b] sem espaços e sem quebrar listas longas.
  writeFileSync(temp, doc.toString({ flowCollectionPadding: false, lineWidth: 0 }), 'utf8');
  renameSync(temp, destino);
}

/**
 * Deixa os perfis de modelo que já estão no arquivo (gestor-*, logistica, financeiro, compras, vendedor-<código>)
 * iguais ao modelo atual, mantendo os usuários. Assim uma regra mais restrita no modelo vale também para quem já foi
 * cadastrado. Devolve os perfis alterados (vazio = nada mudou e o arquivo não foi gravado).
 */
export function sincronizarModelos(): string[] {
  const doc = abrir();
  const alterados: string[] = [];
  for (const item of itens(doc)) {
    const nome = nomeDe(item);
    const modelo = nome ? modeloDe(nome) : null;
    if (!nome || !modelo) continue;
    const usuarios = usuariosDe(item)?.items ?? [];
    const { usuarios: _u, ...atual } = (item.toJSON() ?? {}) as Record<string, unknown>;
    if (JSON.stringify(Object.entries(atual).sort()) === JSON.stringify(Object.entries(modelo).sort())) continue;
    const novo = noDoModelo(doc, modelo, usuarios);
    novo.spaceBefore = item.spaceBefore;
    novo.commentBefore = item.commentBefore;
    const seq = raiz(doc);
    seq.items[seq.items.indexOf(item)] = novo;
    alterados.push(nome);
  }
  if (alterados.length) gravar(doc);
  return alterados;
}
