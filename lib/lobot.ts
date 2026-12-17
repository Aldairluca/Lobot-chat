/**
 * Ponte com o Lobot. Para cada usuário logado e cada módulo (vendas, financeiro...), abre o servidor MCP do
 * Lobot como processo filho, COM O USUÁRIO DAQUELA PESSOA (LOBOT_USUARIO = e-mail). Assim o Lobot aplica o
 * perfil dela (config/perfis.yaml): módulos, lojas, ver vendedores e descontos. As travas de segurança
 * (só SELECT, tabelas e colunas liberadas, limites, log) continuam todas dentro do Lobot.
 *
 * As sessões ficam abertas enquanto a pessoa usa e são fechadas depois de 15 minutos parada.
 */
import 'server-only';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';
import { modulosDe, sincronizarModelos } from './perfis';

export interface FerramentaLobot {
  /** Nome que o Claude vê: modulo__ferramenta. */
  nome: string;
  modulo: string;
  original: string;
  descricao: string;
  esquema: Record<string, unknown>;
}

interface Sessao {
  client: Client;
  modulo: string;
  instrucoes: string;
  ferramentas: FerramentaLobot[];
  ultimoUso: number;
}

/** Ferramentas que não fazem sentido no site (o exportar grava o .xlsx no PC de quem roda o Lobot). */
const OCULTAS = new Set(['exportar']);
const OCIOSO_MS = 15 * 60 * 1000;

// Guardado no globalThis para sobreviver ao recarregamento em modo dev.
const g = globalThis as unknown as {
  __lobotSessoes?: Map<string, Promise<Sessao>>;
  __lobotFaxina?: NodeJS.Timeout;
  __lobotModelosOk?: boolean;
};
const sessoes = (g.__lobotSessoes ??= new Map());

if (!g.__lobotFaxina) {
  g.__lobotFaxina = setInterval(async () => {
    const agora = Date.now();
    for (const [chave, p] of sessoes) {
      try {
        const s = await p;
        if (agora - s.ultimoUso > OCIOSO_MS) {
          sessoes.delete(chave);
          await s.client.close();
        }
      } catch {
        sessoes.delete(chave);
      }
    }
  }, 60_000);
  g.__lobotFaxina.unref?.();
}

export function modulosConfigurados(): string[] {
  return (process.env.LOBOT_MODULOS ?? 'vendas,financeiro')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
}

async function abrir(usuario: string, modulo: string, chave: string): Promise<Sessao> {
  const dir = process.env.LOBOT_DIR;
  if (!dir) throw new Error('LOBOT_DIR não está definido no .env.local do lobot-chat.');
  const transporte = new StdioClientTransport({
    command: process.execPath,
    args: [path.join(dir, 'dist', 'index.js'), '--modulo', modulo, '--transporte', 'stdio'],
    cwd: dir,
    // Só o ambiente básico + o usuário: as chaves do site (Claude, Supabase) não vão para o Lobot.
    env: { ...getDefaultEnvironment(), LOBOT_USUARIO: usuario },
    stderr: 'inherit',
  });
  const client = new Client({ name: 'lobot-chat', version: '0.1.0' });
  transporte.onclose = () => sessoes.delete(chave);
  await client.connect(transporte);
  const { tools } = await client.listTools();
  return {
    client,
    modulo,
    instrucoes: client.getInstructions() ?? '',
    ultimoUso: Date.now(),
    ferramentas: tools
      .filter((t) => !OCULTAS.has(t.name))
      .map((t) => ({
        nome: `${modulo}__${t.name}`,
        modulo,
        original: t.name,
        descricao: t.description ?? '',
        esquema: t.inputSchema as Record<string, unknown>,
      })),
  };
}

function sessao(usuario: string, modulo: string): Promise<Sessao> {
  const chave = `${usuario.toLowerCase()}|${modulo}`;
  let p = sessoes.get(chave);
  if (!p) {
    p = abrir(usuario, modulo, chave);
    sessoes.set(chave, p);
    p.catch(() => sessoes.delete(chave));
  }
  return p;
}

/**
 * Sessões do usuário nos módulos configurados (LOBOT_MODULOS) que o perfil dele libera. Se nenhum abrir, o usuário
 * não está liberado no Lobot.
 */
export async function sessoesDoUsuario(usuario: string): Promise<Sessao[]> {
  // Uma vez por processo (a cada pm2 restart), antes de abrir qualquer sessão: os perfis de modelo já cadastrados
  // passam a seguir o modelo atual (ex.: gerente de loja sem faturamento).
  if (!g.__lobotModelosOk) {
    try {
      const alterados = sincronizarModelos();
      if (alterados.length) console.log('[lobot-chat] perfis ajustados ao modelo:', alterados.join(', '));
      g.__lobotModelosOk = true;
    } catch (e) {
      console.error('[lobot-chat] não consegui ajustar os perfis ao modelo:', e instanceof Error ? e.message : String(e));
    }
  }
  // Só os módulos que o perfil libera (evita abrir o Lobot só para ele recusar). Sem perfil lido, tenta todos:
  // o Lobot recusa e a mensagem de erro explica.
  const doPerfil = modulosDe(usuario);
  const modulos = modulosConfigurados().filter((m) => !doPerfil || doPerfil.includes(m));
  if (!modulos.length) {
    throw new Error(
      `O perfil de ${usuario} só tem módulos que o chat não abre (${doPerfil?.join(', ') || 'nenhum'}). `
        + 'Confira LOBOT_MODULOS no .env.local do lobot-chat.',
    );
  }
  const resultados = await Promise.allSettled(modulos.map((m) => sessao(usuario, m)));
  const ok = resultados.filter((r): r is PromiseFulfilledResult<Sessao> => r.status === 'fulfilled').map((r) => r.value);
  if (!ok.length) {
    const motivo = resultados.find((r): r is PromiseRejectedResult => r.status === 'rejected')?.reason;
    throw new Error(
      `O Lobot não abriu para ${usuario}. Confira se o e-mail está em config/perfis.yaml do Lobot e se o Lobot `
        + `está instalado em LOBOT_DIR. Detalhe: ${motivo instanceof Error ? motivo.message : String(motivo)}`,
    );
  }
  ok.forEach((s) => (s.ultimoUso = Date.now()));
  return ok;
}

/** Fecha as sessões do Lobot do usuário, para a próxima pergunta já abrir com o perfil novo. */
export async function encerrarSessoesDe(usuario: string): Promise<void> {
  const prefixo = `${usuario.trim().toLowerCase()}|`;
  for (const [chave, p] of [...sessoes]) {
    if (!chave.startsWith(prefixo)) continue;
    sessoes.delete(chave);
    try {
      await (await p).client.close();
    } catch {
      // Sessão que nem abriu: nada a fechar.
    }
  }
}

/**
 * Nome do especialista do perfil do usuário (campo especialista do config/perfis.yaml do Lobot). Lido das
 * instruções que o próprio Lobot monta ("Você atende como: X."), para a regra de perfil ficar só no Lobot.
 */
export function especialistaDe(lista: Sessao[]): string | null {
  for (const s of lista) {
    const m = s.instrucoes.match(/^- Você atende como: (.+?)\.?$/m);
    if (m) return m[1].trim();
  }
  return null;
}

/** Executa uma ferramenta do Lobot e devolve o texto da resposta. */
export async function chamarFerramenta(
  lista: Sessao[],
  nome: string,
  argumentos: Record<string, unknown>,
): Promise<{ texto: string; erro: boolean }> {
  const s = lista.find((x) => x.ferramentas.some((f) => f.nome === nome));
  const f = s?.ferramentas.find((x) => x.nome === nome);
  if (!s || !f) return { texto: `Ferramenta ${nome} não existe ou não está liberada para este usuário.`, erro: true };
  s.ultimoUso = Date.now();
  const r = await s.client.callTool({ name: f.original, arguments: argumentos });
  const conteudo = Array.isArray(r.content) ? r.content : [];
  const texto = conteudo
    .map((c: { type?: string; text?: string }) => (c.type === 'text' ? c.text ?? '' : ''))
    .filter(Boolean)
    .join('\n');
  return { texto: texto || '(sem resposta)', erro: Boolean(r.isError) };
}
