/**
 * Perguntas sugeridas da tela inicial, por grupo de especialista (lib/grupos.ts), na tabela lobot_sugestoes do
 * SQLite do servidor. As regras de acesso ficam nas rotas: cada pessoa lê só as ativas do próprio grupo, o admin lê
 * e altera todas, e o clique só incrementa o contador (rota própria, sem acesso de edição).
 */
import 'server-only';
import { randomUUID } from 'node:crypto';
import { banco } from './banco';
import { grupoDoPerfil, ICONES } from './grupos';
import { registrar } from './historico';
import { ehAdmin, perfilDe } from './perfis';

export interface Sugestao {
  id: string;
  especialista: string;
  titulo: string;
  pergunta: string;
  icone: string | null;
  ordem: number;
  ativo: boolean;
  cliques: number;
}

export interface DadosSugestao {
  especialista: string;
  titulo: string;
  pergunta: string;
  icone: string | null;
  ativo: boolean;
}

interface Linha {
  id: string;
  especialista: string;
  titulo: string;
  pergunta: string;
  icone: string | null;
  ordem: number;
  ativo: number;
  cliques: number;
}

const deLinha = (l: Linha): Sugestao => ({ ...l, ativo: l.ativo === 1 });

// ---------------------------------------------------------------------------------------
// Seed: entra uma vez só (marcado em lobot_meta), para não voltar o que o admin apagou.
// As desativadas dependem de ferramenta que o Lobot ainda não tem: o admin ativa quando ela existir.
// ---------------------------------------------------------------------------------------

type Semente = [titulo: string, pergunta: string, icone: string, ativo?: boolean];

const SEED: Record<string, Semente[]> = {
  vendedor: [
    // Vendedor não vê faturamento: a resposta vem em número de vendas.
    ['Minhas vendas do mês', 'Quantas vendas eu fiz neste mês até hoje?', 'vendas'],
    ['Consultar estoque', 'Qual o estoque do produto [código ou nome] em cada loja?', 'estoque'],
    ['Meus produtos mais vendidos', 'Quais foram meus 10 produtos mais vendidos nos últimos 30 dias?', 'ranking'],
    ['Clientes que pararam de comprar', 'Quais clientes da minha carteira pararam de comprar?', 'clientes'],
    // TODO: falta no Lobot uma ferramenta de orçamentos (pedidos não faturados) por vendedor.
    ['Meus orçamentos em aberto', 'Quais orçamentos meus estão em aberto?', 'documento', false],
  ],
  gestor: [
    // Gerente não vê faturamento, totais da loja nem ranking de vendedores (decisão da diretoria).
    ['Estoque de um produto', 'Qual o estoque e o preço do produto [código ou nome] na loja?', 'estoque'],
    ['O que pedir ao CD', 'O que preciso pedir de transferência ao CD para a loja?', 'transferencia'],
    ['Transferências em aberto', 'Quais pedidos de transferência da loja estão em aberto?', 'calendario'],
    ['Produtos mais vendidos', 'Quais os 10 produtos mais vendidos da loja neste mês, em quantidade?', 'ranking'],
    ['Entregas da semana', 'Quantas entregas a loja teve esta semana, por dia?', 'entrega'],
  ],
  financeiro: [
    // TODO: o módulo financeiro do Lobot ainda não tem ferramentas; ativar quando existirem.
    ['Contas a receber da semana', 'Quanto temos a receber vencendo esta semana, por loja?', 'dinheiro', false],
    ['Clientes em atraso', 'Quais clientes estão com títulos em atraso há mais de 30 dias?', 'alerta', false],
    ['Comparar com ano passado', 'Compara as vendas a prazo deste mês com o mesmo mês do ano passado', 'comparar', false],
    ['Contas a pagar da semana', 'Quanto temos a pagar vencendo esta semana?', 'calendario', false],
  ],
  logistica: [
    ['Entregas de amanhã', 'Quantas entregas estão previstas para amanhã, por loja, e quantas já saíram?', 'calendario'],
    ['Entregas por loja', 'Quantas entregas cada loja teve esta semana?', 'entrega'],
    ['Itens que mais vão para entrega', 'Quais itens mais foram para entrega nos últimos 30 dias, em quantidade?', 'estoque'],
    ['Transferências em aberto', 'Quais pedidos de transferência estão em aberto e há quantos dias?', 'transferencia'],
    // TODO: falta no Lobot uma ferramenta que liste entregas atrasadas e pendentes, pedido a pedido.
    ['Entregas atrasadas', 'Quais pedidos estão com entrega atrasada hoje?', 'alerta', false],
    ['Pedidos pendentes', 'Quais pedidos estão pendentes de entrega, ordenados pela data?', 'documento', false],
  ],
  // TODO: revisar as sugestões de compras.
  compras: [
    ['Itens que pararam de vender', 'Quais itens pararam de vender no último mês comparado ao mês anterior?', 'alerta'],
    ['Situação de um item', 'Qual a situação do item [código ou nome]: estoque, venda por mês e pedidos?', 'busca'],
    ['O que transferir entre lojas', 'O que transferir entre as lojas esta semana?', 'transferencia'],
    ['Transferências em aberto', 'Quais pedidos de transferência estão em aberto?', 'calendario'],
    ['Queda de venda', 'Por que a venda da seção [nome da seção] caiu este mês em relação ao mês passado?', 'comparar'],
  ],
  // TODO: revisar as sugestões do fiscal. O perfil e as ferramentas fiscais ainda não existem (módulo adiado).
  fiscal: [
    ['Notas canceladas do mês', 'Quantas notas fiscais foram canceladas neste mês, por loja?', 'documento', false],
    ['Resumo por CFOP', 'Qual o resumo das vendas deste mês por CFOP?', 'documento', false],
    ['NF-e rejeitadas', 'Quais NF-e foram rejeitadas ou estão pendentes de autorização?', 'alerta', false],
    ['Impostos do mês', 'Quanto foi de ICMS nas saídas deste mês, por loja?', 'dinheiro', false],
  ],
  // TODO: revisar as sugestões da diretoria.
  admin: [
    ['Faturamento de ontem', 'Qual foi o faturamento e a margem de ontem por loja?', 'dinheiro'],
    ['Mês contra mês passado', 'Como está o faturamento deste mês contra o mesmo período do mês passado, por loja?', 'comparar'],
    ['Ranking de vendedores', 'Qual o ranking de vendedores no mês passado?', 'ranking'],
    ['Descontos por vendedor', 'Quais vendedores deram mais desconto neste mês?', 'alerta'],
    ['Clientes parados', 'Quais clientes frequentes pararam de comprar?', 'clientes'],
    ['Entregas de ontem', 'Quantas entregas saíram ontem, por loja?', 'entrega'],
  ],
};

function semear(): void {
  const db = banco();
  if (db.prepare("SELECT 1 FROM lobot_meta WHERE chave = 'sugestoes_seed'").get()) return;
  const agora = new Date().toISOString();
  const ins = db.prepare(
    'INSERT INTO lobot_sugestoes (id, especialista, titulo, pergunta, icone, ordem, ativo, cliques, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)',
  );
  db.exec('BEGIN');
  try {
    for (const [grupo, lista] of Object.entries(SEED)) {
      lista.forEach(([titulo, pergunta, icone, ativo = true], i) =>
        ins.run(randomUUID(), grupo, titulo, pergunta, icone, (i + 1) * 10, ativo ? 1 : 0, agora, agora),
      );
    }
    db.prepare("INSERT INTO lobot_meta (chave, valor) VALUES ('sugestoes_seed', ?)").run(agora);
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

/** Grupo de especialista de quem está logado (admin = diretoria), ou null se a pessoa não está em nenhum perfil. */
export function grupoDoUsuario(email: string): string | null {
  if (ehAdmin(email)) return 'admin';
  const perfil = perfilDe(email);
  return perfil ? grupoDoPerfil(perfil) : null;
}

// ---------------------------------------------------------------------------------------
// Leitura
// ---------------------------------------------------------------------------------------

/** Sugestões ativas de um grupo, na ordem (tela inicial). */
export function sugestoesAtivas(grupo: string): Sugestao[] {
  semear();
  return (banco()
    .prepare('SELECT id, especialista, titulo, pergunta, icone, ordem, ativo, cliques FROM lobot_sugestoes WHERE especialista = ? AND ativo = 1 ORDER BY ordem, created_at')
    .all(grupo) as unknown as Linha[]).map(deLinha);
}

/** Todas, de todos os grupos (tela do admin). */
export function todasAsSugestoes(): Sugestao[] {
  semear();
  return (banco()
    .prepare('SELECT id, especialista, titulo, pergunta, icone, ordem, ativo, cliques FROM lobot_sugestoes ORDER BY especialista, ordem, created_at')
    .all() as unknown as Linha[]).map(deLinha);
}

function porId(id: string): Sugestao | null {
  const l = banco()
    .prepare('SELECT id, especialista, titulo, pergunta, icone, ordem, ativo, cliques FROM lobot_sugestoes WHERE id = ?')
    .get(id) as unknown as Linha | undefined;
  return l ? deLinha(l) : null;
}

/**
 * Conta um clique. Só conta se a sugestão está ativa e é do grupo de quem clicou (ou se quem clicou é admin):
 * a pessoa não consegue mexer em mais nada da sugestão por aqui.
 */
export function contarClique(id: string, grupoDeQuemClicou: string, admin: boolean): boolean {
  const s = porId(id);
  if (!s || !s.ativo || (!admin && s.especialista !== grupoDeQuemClicou)) return false;
  banco().prepare('UPDATE lobot_sugestoes SET cliques = cliques + 1 WHERE id = ?').run(id);
  return true;
}

// ---------------------------------------------------------------------------------------
// Alterações (só admin; as rotas conferem) — cada uma entra no histórico dos especialistas
// ---------------------------------------------------------------------------------------

export function validarSugestao(d: DadosSugestao): string | null {
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(d.especialista)) return 'Escolha o especialista.';
  if (!d.titulo.trim() || d.titulo.trim().length > 60) return 'O título precisa ter de 1 a 60 caracteres.';
  if (!d.pergunta.trim() || d.pergunta.trim().length > 500) return 'A pergunta precisa ter de 1 a 500 caracteres.';
  if (d.icone !== null && !(d.icone in ICONES)) return 'Ícone desconhecido.';
  return null;
}

const noHistorico = (grupo: string) => `sugestões/${grupo}`;

export function criarSugestao(d: DadosSugestao, autor: string): Sugestao {
  const motivo = validarSugestao(d);
  if (motivo) throw new Error(motivo);
  semear();
  const db = banco();
  const max = db.prepare('SELECT COALESCE(MAX(ordem), 0) AS m FROM lobot_sugestoes WHERE especialista = ?').get(d.especialista) as unknown as { m: number };
  const agora = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    'INSERT INTO lobot_sugestoes (id, especialista, titulo, pergunta, icone, ordem, ativo, cliques, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)',
  ).run(id, d.especialista, d.titulo.trim(), d.pergunta.trim(), d.icone, max.m + 10, d.ativo ? 1 : 0, agora, agora);
  registrar(autor, noHistorico(d.especialista), 'sugestão criada', `"${d.titulo.trim()}"${d.ativo ? '' : ' (desativada)'}`);
  return porId(id)!;
}

export function editarSugestao(id: string, d: DadosSugestao, autor: string): Sugestao {
  const motivo = validarSugestao(d);
  if (motivo) throw new Error(motivo);
  const antes = porId(id);
  if (!antes) throw new Error('Sugestão não encontrada.');
  const mudou = antes.especialista !== d.especialista;
  const db = banco();
  const ordem = mudou
    ? (db.prepare('SELECT COALESCE(MAX(ordem), 0) AS m FROM lobot_sugestoes WHERE especialista = ?').get(d.especialista) as unknown as { m: number }).m + 10
    : antes.ordem;
  db.prepare('UPDATE lobot_sugestoes SET especialista = ?, titulo = ?, pergunta = ?, icone = ?, ativo = ?, ordem = ?, updated_at = ? WHERE id = ?').run(
    d.especialista, d.titulo.trim(), d.pergunta.trim(), d.icone, d.ativo ? 1 : 0, ordem, new Date().toISOString(), id,
  );
  const partes: string[] = [];
  if (antes.titulo !== d.titulo.trim()) partes.push(`título: "${antes.titulo}" → "${d.titulo.trim()}"`);
  if (antes.pergunta !== d.pergunta.trim()) partes.push('pergunta alterada');
  if (antes.icone !== d.icone) partes.push('ícone alterado');
  if (antes.ativo !== d.ativo) partes.push(d.ativo ? 'ativada' : 'desativada');
  if (mudou) partes.push(`movida para ${d.especialista}`);
  registrar(autor, noHistorico(antes.especialista), 'sugestão alterada', `"${antes.titulo}": ${partes.join('; ') || 'sem mudança'}`);
  return porId(id)!;
}

export function apagarSugestao(id: string, autor: string): void {
  const s = porId(id);
  if (!s) throw new Error('Sugestão não encontrada.');
  banco().prepare('DELETE FROM lobot_sugestoes WHERE id = ?').run(id);
  registrar(autor, noHistorico(s.especialista), 'sugestão apagada', `"${s.titulo}" (${s.cliques} clique(s))`);
}

/** Sobe ou desce uma posição dentro do grupo (troca a ordem com a vizinha). */
export function moverSugestao(id: string, direcao: 'subir' | 'descer', autor: string): void {
  const s = porId(id);
  if (!s) throw new Error('Sugestão não encontrada.');
  const db = banco();
  const lista = (db
    .prepare('SELECT id, ordem FROM lobot_sugestoes WHERE especialista = ? ORDER BY ordem, created_at')
    .all(s.especialista) as unknown as { id: string; ordem: number }[]);
  const i = lista.findIndex((x) => x.id === id);
  const j = direcao === 'subir' ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= lista.length) return;
  // Renumera o grupo de 10 em 10 com a troca, para não depender de ordens repetidas.
  [lista[i], lista[j]] = [lista[j], lista[i]];
  const upd = db.prepare('UPDATE lobot_sugestoes SET ordem = ? WHERE id = ?');
  db.exec('BEGIN');
  try {
    lista.forEach((x, k) => upd.run((k + 1) * 10, x.id));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  registrar(autor, noHistorico(s.especialista), 'sugestão reordenada', `"${s.titulo}" ${direcao === 'subir' ? 'subiu' : 'desceu'} para a posição ${j + 1}`);
}
