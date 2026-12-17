/**
 * Tela de usuários (só perfil admin). Uma pessoa usa o chat quando tem as duas coisas:
 *  - conta no Supabase (e-mail e senha), para entrar;
 *  - o e-mail num perfil do config/perfis.yaml do Lobot, que define o que ela vê.
 * Esta rota mexe nas duas de uma vez.
 */
import { NextResponse } from 'next/server';
import type { User } from '@supabase/supabase-js';
import { apagarConversasDe } from '@/lib/conversas';
import { encerrarSessoesDe } from '@/lib/lobot';
import { definirPerfil, ehAdmin, lerPerfis, perfilDe, perfilDoVendedor, perfisParaEscolher } from '@/lib/perfis';
import { supabaseAdmin } from '@/lib/supabase-admin';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SENHA_MIN = 8;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface UsuarioTela {
  email: string;
  perfil: string | null;
  temConta: boolean;
  ultimoAcesso: string | null;
  criadoEm: string | null;
  euMesmo: boolean;
}

class Recusa extends Error {
  constructor(msg: string, public status = 400) {
    super(msg);
  }
}

/** E-mail do admin logado; recusa quem não é admin. */
async function admin(): Promise<string> {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) throw new Recusa('Sessão expirada. Entre de novo.', 401);
  if (!ehAdmin(user.email)) throw new Recusa('Só o perfil admin pode gerenciar usuários.', 403);
  return user.email.toLowerCase();
}

async function todasAsContas(): Promise<User[]> {
  const sb = supabaseAdmin();
  const contas: User[] = [];
  for (let page = 1; ; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(`Supabase: ${error.message}`);
    contas.push(...data.users);
    if (data.users.length < 1000) return contas;
  }
}

async function contaDe(email: string): Promise<User | null> {
  return (await todasAsContas()).find((u) => u.email?.toLowerCase() === email) ?? null;
}

function lerEmail(v: unknown): string {
  const e = typeof v === 'string' ? v.trim().toLowerCase() : '';
  if (!EMAIL.test(e)) throw new Recusa('E-mail inválido.');
  return e;
}

function lerSenha(v: unknown): string {
  const s = typeof v === 'string' ? v : '';
  if (s.length < SENHA_MIN) throw new Recusa(`A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`);
  return s;
}

/** Opção da tela que vira um perfil individual vendedor-<código>. */
const OPCAO_VENDEDOR = 'vendedor';

/** Perfil escolhido na tela; para vendedor, o perfil individual com o código dele. */
function lerPerfil(v: unknown, codigoVendedor: unknown): string {
  const p = typeof v === 'string' ? v.trim() : '';
  if (p === OPCAO_VENDEDOR) {
    const codigo = Number(String(codigoVendedor ?? '').trim());
    if (!Number.isInteger(codigo) || codigo <= 0) throw new Recusa('Informe o código do vendedor no CISS (só números).');
    return perfilDoVendedor(codigo);
  }
  if (!perfisParaEscolher().some((x) => x.perfil === p)) throw new Recusa('Escolha um perfil da lista.');
  return p;
}

function responder(e: unknown) {
  if (e instanceof Recusa) return NextResponse.json({ erro: e.message }, { status: e.status });
  const msg = e instanceof Error ? e.message : String(e);
  console.error('[lobot-chat] admin:', msg);
  return NextResponse.json({ erro: msg }, { status: 500 });
}

/** Lista contas e perfis juntos, mais os perfis que podem ser escolhidos. */
export async function GET() {
  try {
    const eu = await admin();
    const perfis = lerPerfis();
    const contas = await todasAsContas();
    const lista = new Map<string, UsuarioTela>();

    for (const c of contas) {
      const email = c.email?.toLowerCase();
      if (!email) continue;
      lista.set(email, {
        email,
        perfil: perfilDe(email, perfis),
        temConta: true,
        ultimoAcesso: c.last_sign_in_at ?? null,
        criadoEm: c.created_at ?? null,
        euMesmo: email === eu,
      });
    }
    // E-mails que estão num perfil mas ainda não têm conta (entradas sem @, como "aldair", são do Claude desktop).
    for (const p of perfis) {
      for (const u of p.usuarios) {
        const email = u.toLowerCase();
        if (!email.includes('@') || lista.has(email)) continue;
        lista.set(email, { email, perfil: p.perfil, temConta: false, ultimoAcesso: null, criadoEm: null, euMesmo: email === eu });
      }
    }

    return NextResponse.json({
      usuarios: [...lista.values()].sort((a, b) => a.email.localeCompare(b.email)),
      perfis: perfisParaEscolher(),
    });
  } catch (e) {
    return responder(e);
  }
}

/** Cria a conta (ou só a senha, se o e-mail já estava num perfil) e coloca o e-mail no perfil. */
export async function POST(req: Request) {
  try {
    const eu = await admin();
    const corpo = await req.json().catch(() => ({}));
    const email = lerEmail(corpo.email);
    const senha = lerSenha(corpo.senha);
    const perfil = lerPerfil(corpo.perfil, corpo.vendedor);

    if (await contaDe(email)) throw new Recusa('Já existe uma conta com esse e-mail. Use a lista para mudar o perfil ou a senha.');

    const sb = supabaseAdmin();
    const { data, error } = await sb.auth.admin.createUser({ email, password: senha, email_confirm: true });
    if (error) throw new Recusa(`Supabase recusou: ${error.message}`);

    const perfilAntes = perfilDe(email);
    try {
      definirPerfil(email, perfil, eu);
    } catch (e) {
      // Sem perfil a conta não serve para nada: desfaz para não ficar pela metade.
      await sb.auth.admin.deleteUser(data.user.id);
      throw new Recusa(e instanceof Error ? e.message : String(e));
    }
    if (perfilAntes !== perfil) await encerrarSessoesDe(email);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return responder(e);
  }
}

/** Muda o perfil e/ou a senha de alguém. */
export async function PATCH(req: Request) {
  try {
    const eu = await admin();
    const corpo = await req.json().catch(() => ({}));
    const email = lerEmail(corpo.email);

    if (corpo.perfil !== undefined) {
      const perfil = lerPerfil(corpo.perfil, corpo.vendedor);
      if (email === eu && perfil !== perfilDe(eu)) throw new Recusa('Você não pode mudar o seu próprio perfil por aqui (perderia o acesso a esta tela).');
      definirPerfil(email, perfil, eu);
      await encerrarSessoesDe(email);
    }

    if (corpo.senha !== undefined) {
      const senha = lerSenha(corpo.senha);
      const sb = supabaseAdmin();
      const conta = await contaDe(email);
      if (conta) {
        const { error } = await sb.auth.admin.updateUserById(conta.id, { password: senha });
        if (error) throw new Recusa(`Supabase recusou: ${error.message}`);
      } else {
        // E-mail que só estava no perfis.yaml: a "nova senha" cria a conta.
        const { error } = await sb.auth.admin.createUser({ email, password: senha, email_confirm: true });
        if (error) throw new Recusa(`Supabase recusou: ${error.message}`);
      }
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return responder(e);
  }
}

/** Tira o acesso: apaga a conta, tira o e-mail do perfis.yaml e apaga as conversas salvas da pessoa. */
export async function DELETE(req: Request) {
  try {
    const eu = await admin();
    const corpo = await req.json().catch(() => ({}));
    const email = lerEmail(corpo.email);
    if (email === eu) throw new Recusa('Você não pode remover o seu próprio acesso.');

    // Primeiro o perfil: se a gravação falhar, a conta continua como estava.
    if (perfilDe(email)) definirPerfil(email, null, eu);
    const conta = await contaDe(email);
    if (conta) {
      const { error } = await supabaseAdmin().auth.admin.deleteUser(conta.id);
      if (error) throw new Recusa(`O e-mail saiu do perfil, mas o Supabase não apagou a conta: ${error.message}`);
    }
    await encerrarSessoesDe(email);
    apagarConversasDe(email);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return responder(e);
  }
}
