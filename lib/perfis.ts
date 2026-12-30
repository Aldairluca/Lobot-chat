/**
 * Leitura e gravação do config/perfis.yaml do Lobot (em LOBOT_DIR), para a tela de usuários.
 *
 * O perfis.yaml é a fonte da verdade. A tela Usuários coloca e tira pessoas dos perfis (um perfil dos MODELOS
 * abaixo é criado quando entra a primeira pessoa); a tela Especialistas edita o perfil inteiro (nome do
 * especialista, instruções, módulos, lojas, travas e ferramentas). Perfil sem ninguém fica com uma vaga reservada
 * (o Lobot não aceita lista vazia) e não se perde. Toda mudança vai para o histórico (lib/historico.ts).
 * A gravação mantém comentários e estilo, guarda uma cópia em perfis.yaml.bak e confere as regras do Lobot antes
 * de salvar: um arquivo inválido faria o Lobot não abrir para ninguém.
 */
import 'server-only';
import { copyFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isMap, isScalar, isSeq, parseDocument, type Document, type YAMLMap, type YAMLSeq } from 'yaml';
import { LOJAS, MODULOS } from './catalogo';
import { grupoDoPerfil } from './grupos';
import { registrar, resumirMudanca } from './historico';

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
 * NÃO vê faturamento, margem nem totais de venda da loja (comparar_itens, diagnostico_queda, simular_retirada_mix
 * ficam fora; faturamento_margem e itens_que_pararam só com quantidades), nem ranking e descontos da equipe, nem
 * clientes (clientes_parados fora).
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
    ver_faturamento: false,
    ferramentas: [
      'estoque_preco',
      'situacao_item',
      'sugestao_transferencia',
      'pedidos_transferencia_abertos',
      'transferencias_cd',
      'entregas_periodo',
      'itens_entrega',
      // Sem faturamento: só o número de vendas e o ranking de produtos por quantidade (sem R$).
      'faturamento_margem',
      // Itens parados, em quantidade (sem valor, custo nem margem).
      'itens_que_pararam',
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
    ver_faturamento: false,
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
      'pedidos_compra_abertos',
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
    ver_faturamento: false,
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
    usuarios: (usuariosDe(item)?.items ?? []).map((u) => textoDe(u) ?? '').filter((u) => u && !ehReserva(u)),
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

/**
 * Um usuário de um perfil do grupo (lib/grupos.ts), para o botão "Testar" das sugestões: o admin pergunta e o Lobot
 * responde com as travas daquele perfil. Vale também o usuário de reserva de um perfil vazio. null = nenhum perfil.
 */
export function usuarioParaTestar(grupo: string): { usuario: string; perfil: string } | null {
  for (const item of itens(abrir())) {
    const perfil = nomeDe(item) ?? '';
    if (!perfil || ehPerfilDeTeste(perfil) || grupoDoPerfil(perfil) !== grupo) continue;
    const usuario = (usuariosDe(item)?.items ?? []).map((u) => textoDe(u) ?? '').find(Boolean);
    if (usuario) return { usuario, perfil };
  }
  return null;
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

/** Lojas do perfil do usuário (vazio se ele não está em nenhum perfil ou o arquivo não pôde ser lido). */
export function lojasDe(email: string): number[] {
  try {
    const e = email.trim().toLowerCase();
    const item = itens(abrir()).find((i) => (usuariosDe(i)?.items ?? []).some((u) => (textoDe(u) ?? '').toLowerCase() === e));
    return item ? completoDe(item).lojas : [];
  } catch {
    return [];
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
 * Vaga reservada: o Lobot não aceita perfil sem usuário, então quando sai a última pessoa o perfil fica com
 * "reserva-<perfil>" na lista. Não é e-mail, ninguém entra com ela, e a tela não a mostra. Sai sozinha quando
 * alguém entra no perfil. Assim o perfil (e o que o admin configurou nele) não se perde.
 */
const reservaDe = (perfil: string) => `reserva-${perfil}`;
export const ehReserva = (usuario: string) => usuario.toLowerCase().startsWith('reserva-');

/** Usuários de verdade da lista (sem a vaga reservada). */
const pessoas = (seq: YAMLSeq) => seq.items.map((u) => textoDe(u) ?? '').filter((u) => u && !ehReserva(u));

/**
 * Coloca o e-mail no perfil indicado (tirando de qualquer outro), ou tira de todos com perfil = null.
 * Perfil de modelo que ainda não existe é criado. Perfil que fica sem ninguém ganha a vaga reservada.
 * Cada entrada e saída vai para o histórico, com o autor.
 */
export function definirPerfil(email: string, perfil: string | null, autor = 'sistema'): void {
  const e = email.trim().toLowerCase();
  const doc = abrir();
  const eventos: [string, string, string][] = [];

  if (perfil !== null && ehPerfilDeTeste(perfil)) throw new Error('Perfis de teste não podem ser usados pela tela.');
  if (perfil !== null && !itens(doc).some((i) => nomeDe(i) === perfil) && !modeloDe(perfil)) {
    throw new Error(`O perfil "${perfil}" não existe no perfis.yaml.`);
  }

  // Tira o e-mail dos outros perfis.
  for (const item of itens(doc)) {
    const nome = nomeDe(item);
    const seq = usuariosDe(item);
    if (!seq || !nome || nome === perfil) continue;
    const antes = seq.items.length;
    seq.items = seq.items.filter((u) => (textoDe(u) ?? '').toLowerCase() !== e);
    if (seq.items.length === antes) continue;
    eventos.push([nome, 'usuario', `saiu: ${e}`]);
    if (seq.items.length === 0) seq.add(doc.createNode(reservaDe(nome)));
  }

  // Coloca no perfil escolhido, criando a partir do modelo se ainda não existe.
  if (perfil !== null) {
    let item = itens(doc).find((i) => nomeDe(i) === perfil);
    if (!item) {
      item = noDoModelo(doc, modeloDe(perfil)!, [e]);
      item.spaceBefore = true;
      item.commentBefore = ' Criado pela tela do Lobot Chat.';
      raiz(doc).items.push(item);
      eventos.push([perfil, 'criado', 'criado a partir do modelo']);
      eventos.push([perfil, 'usuario', `entrou: ${e}`]);
    } else {
      const seq = usuariosDe(item);
      if (!seq) throw new Error(`O perfil "${perfil}" não tem a lista usuarios no perfis.yaml.`);
      if (!seq.items.some((u) => (textoDe(u) ?? '').toLowerCase() === e)) {
        seq.items = seq.items.filter((u) => !ehReserva(textoDe(u) ?? ''));
        seq.add(doc.createNode(e));
        eventos.push([perfil, 'usuario', `entrou: ${e}`]);
      }
    }
  }

  conferirUsuarios(doc);
  gravar(doc);
  for (const [nome, acao, resumo] of eventos) registrar(autor, nome, acao, resumo);
}

/** Regras do Lobot sobre usuários: ninguém em dois perfis, nenhum perfil com a lista vazia. */
function conferirUsuarios(doc: Document): void {
  const vistos = new Set<string>();
  for (const item of itens(doc)) {
    const seq = usuariosDe(item);
    if (!seq?.items.length) throw new Error(`O perfil "${nomeDe(item)}" ficaria sem a lista de usuários.`);
    for (const u of seq.items.map((x) => textoDe(x) ?? '')) {
      const k = u.toLowerCase();
      if (vistos.has(k)) throw new Error(`O usuário ${u} ficaria em mais de um perfil.`);
      vistos.add(k);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Perfil completo (tela Especialistas)

export interface PerfilCompleto {
  perfil: string;
  especialista: string;
  instrucoes: string;
  /** E-mails (sem a vaga reservada). Só leitura aqui: quem muda é definirPerfil. */
  usuarios: string[];
  modulos: string[];
  lojas: number[];
  ver_vendedores: boolean;
  ver_desconto: boolean;
  ver_margem: boolean;
  ver_faturamento: boolean;
  vendedor: number | null;
  /** null = todas as ferramentas dos módulos (o Lobot aplica as travas). */
  ferramentas: string[] | null;
}

export type DadosPerfil = Omit<PerfilCompleto, 'usuarios'>;

function completoDe(item: YAMLMap): PerfilCompleto {
  const j = (item.toJSON() ?? {}) as Record<string, unknown>;
  const lista = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return {
    perfil: String(j.perfil ?? ''),
    especialista: String(j.especialista ?? ''),
    instrucoes: String(j.instrucoes ?? ''),
    usuarios: lista(j.usuarios).filter((u) => !ehReserva(u)),
    modulos: lista(j.modulos),
    lojas: Array.isArray(j.lojas) ? j.lojas.map(Number) : [],
    ver_vendedores: j.ver_vendedores === true,
    ver_desconto: j.ver_desconto === true,
    ver_margem: j.ver_margem !== false,
    ver_faturamento: j.ver_faturamento !== false,
    vendedor: typeof j.vendedor === 'number' ? j.vendedor : null,
    ferramentas: Array.isArray(j.ferramentas) ? j.ferramentas.map(String) : null,
  };
}

/** Todos os perfis da tela Especialistas (sem os de teste). */
export function perfisCompletos(): PerfilCompleto[] {
  return itens(abrir())
    .map(completoDe)
    .filter((p) => p.perfil && !ehPerfilDeTeste(p.perfil));
}

/** Confere os dados com as mesmas regras do Lobot (src/nucleo/perfis.ts). Devolve o motivo, ou null. */
export function validarPerfil(d: DadosPerfil): string | null {
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(d.perfil)) return 'Nome do perfil: só letras minúsculas, números e hífen (ex.: gestor-manoa).';
  if (ehPerfilDeTeste(d.perfil) || d.perfil.startsWith('reserva-')) return 'Esse nome de perfil é reservado.';
  if (!d.especialista.trim() || d.especialista.length > 80) return 'Dê um nome ao especialista (até 80 caracteres).';
  if (d.instrucoes.length > 2000) return 'As instruções podem ter até 2.000 caracteres.';
  if (!d.modulos.length || d.modulos.some((m) => !(MODULOS as readonly string[]).includes(m))) return 'Escolha ao menos um módulo da lista.';
  if (!d.lojas.length || d.lojas.some((l) => !LOJAS[l])) return 'Escolha ao menos uma loja.';
  if (d.vendedor !== null && (!Number.isInteger(d.vendedor) || d.vendedor <= 0)) return 'Código do vendedor inválido.';
  if (d.vendedor !== null && (d.ver_vendedores || d.ver_desconto)) {
    return 'Perfil de vendedor não pode ver outros vendedores nem descontos (regra do Lobot).';
  }
  if (d.ferramentas !== null && (!d.ferramentas.length || d.ferramentas.some((f) => !/^[a-z_]+$/.test(f)))) {
    return 'Escolha ao menos uma ferramenta, ou marque "todas as ferramentas dos módulos".';
  }
  return null;
}

/** Objeto na ordem do arquivo; campos vazios ficam de fora. */
function paraYaml(d: DadosPerfil, usuarios: string[]): Record<string, unknown> {
  return {
    perfil: d.perfil,
    especialista: d.especialista.trim(),
    ...(d.instrucoes.trim() ? { instrucoes: d.instrucoes.trim() } : {}),
    usuarios,
    modulos: d.modulos,
    lojas: [...d.lojas].sort((a, b) => a - b),
    ver_vendedores: d.ver_vendedores,
    ver_desconto: d.ver_desconto,
    ver_margem: d.ver_margem,
    ...(d.ver_faturamento ? {} : { ver_faturamento: false }),
    ...(d.vendedor !== null ? { vendedor: d.vendedor } : {}),
    ...(d.ferramentas !== null ? { ferramentas: d.ferramentas } : {}),
  };
}

const semUsuarios = (p: PerfilCompleto): DadosPerfil => {
  const { usuarios: _u, ...resto } = p;
  return resto;
};

/**
 * Cria (novo = true) ou altera um perfil, mantendo os usuários. Grava o histórico com o que mudou.
 * Devolve os e-mails do perfil, para fechar as sessões do Lobot deles.
 */
export function salvarPerfil(d: DadosPerfil, autor: string, novo: boolean): string[] {
  const motivo = validarPerfil(d);
  if (motivo) throw new Error(motivo);
  const doc = abrir();
  const item = itens(doc).find((i) => nomeDe(i) === d.perfil);
  if (novo && item) throw new Error(`Já existe um perfil "${d.perfil}".`);
  if (!novo && !item) throw new Error(`O perfil "${d.perfil}" não existe mais no perfis.yaml.`);

  const antes = item ? semUsuarios(completoDe(item)) : null;
  const usuarios = item ? (usuariosDe(item)?.items ?? []).map((u) => textoDe(u) ?? '').filter(Boolean) : [reservaDe(d.perfil)];
  const no = doc.createNode(paraYaml(d, usuarios)) as YAMLMap;
  for (const par of no.items) if (isSeq(par.value)) par.value.flow = true;
  if (item) {
    no.spaceBefore = item.spaceBefore;
    no.commentBefore = item.commentBefore;
    raiz(doc).items[raiz(doc).items.indexOf(item)] = no;
  } else {
    no.spaceBefore = true;
    no.commentBefore = ' Criado pela tela Especialistas do Lobot Chat.';
    raiz(doc).items.push(no);
  }
  conferirUsuarios(doc);
  gravar(doc);
  const depois = semUsuarios(completoDe(no));
  registrar(autor, d.perfil, novo ? 'criado' : 'alterado', resumirMudanca(antes, depois), antes, depois);
  return usuarios.filter((u) => !ehReserva(u));
}

/** Apaga um perfil sem ninguém (o admin não pode ser apagado). */
export function apagarPerfil(nome: string, autor: string): void {
  if (nome === PERFIL_ADMIN) throw new Error('O perfil admin não pode ser apagado.');
  const doc = abrir();
  const item = itens(doc).find((i) => nomeDe(i) === nome);
  if (!item) throw new Error(`O perfil "${nome}" não existe.`);
  const seq = usuariosDe(item);
  if (seq && pessoas(seq).length) throw new Error('Tire as pessoas deste perfil antes de apagá-lo (tela Usuários).');
  const antes = semUsuarios(completoDe(item));
  raiz(doc).items.splice(raiz(doc).items.indexOf(item), 1);
  gravar(doc);
  registrar(autor, nome, 'apagado', 'apagado', antes, null);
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
