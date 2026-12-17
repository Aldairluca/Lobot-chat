/**
 * Tela Especialistas (só perfil admin): ler, criar, alterar e apagar perfis do perfis.yaml do Lobot, com histórico.
 * Quem entra e sai de cada perfil continua sendo feito pela rota de usuários.
 */
import { NextResponse } from 'next/server';
import { CATALOGO } from '@/lib/catalogo';
import { listarHistorico } from '@/lib/historico';
import { encerrarSessoesDe, modulosConfigurados } from '@/lib/lobot';
import { apagarPerfil, ehAdmin, perfisCompletos, salvarPerfil, type DadosPerfil } from '@/lib/perfis';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

class Recusa extends Error {
  constructor(msg: string, public status = 400) {
    super(msg);
  }
}

async function admin(): Promise<string> {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) throw new Recusa('Sessão expirada. Entre de novo.', 401);
  if (!ehAdmin(user.email)) throw new Recusa('Só o perfil admin pode mexer nos especialistas.', 403);
  return user.email.toLowerCase();
}

function responder(e: unknown) {
  if (e instanceof Recusa) return NextResponse.json({ erro: e.message }, { status: e.status });
  const msg = e instanceof Error ? e.message : String(e);
  console.error('[lobot-chat] especialistas:', msg);
  return NextResponse.json({ erro: msg }, { status: 400 });
}

/** Dados vindos da tela, já no formato do perfil (a validação de verdade é em salvarPerfil). */
function lerDados(c: Record<string, unknown>): DadosPerfil {
  const lista = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  return {
    perfil: String(c.perfil ?? '').trim().toLowerCase(),
    especialista: String(c.especialista ?? ''),
    instrucoes: String(c.instrucoes ?? ''),
    modulos: lista(c.modulos),
    lojas: Array.isArray(c.lojas) ? c.lojas.map(Number) : [],
    ver_vendedores: c.ver_vendedores === true,
    ver_desconto: c.ver_desconto === true,
    ver_margem: c.ver_margem === true,
    ver_faturamento: c.ver_faturamento === true,
    vendedor: c.vendedor === null || c.vendedor === undefined || c.vendedor === '' ? null : Number(c.vendedor),
    ferramentas: c.ferramentas === null ? null : lista(c.ferramentas),
  };
}

async function fecharSessoes(emails: string[]) {
  for (const e of emails) await encerrarSessoesDe(e);
}

export async function GET() {
  try {
    await admin();
    return NextResponse.json({
      perfis: perfisCompletos(),
      catalogo: CATALOGO,
      modulosServidor: modulosConfigurados(),
      historico: listarHistorico(undefined, 200),
    });
  } catch (e) {
    return responder(e);
  }
}

/** Cria um especialista novo (sem ninguém; as pessoas entram pela tela Usuários ou aqui). */
export async function POST(req: Request) {
  try {
    const eu = await admin();
    salvarPerfil(lerDados(await req.json().catch(() => ({}))), eu, true);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return responder(e);
  }
}

/** Altera um especialista. Quem está nele passa a seguir a regra nova na próxima pergunta. */
export async function PUT(req: Request) {
  try {
    const eu = await admin();
    const dados = lerDados(await req.json().catch(() => ({})));
    await fecharSessoes(salvarPerfil(dados, eu, false));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return responder(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const eu = await admin();
    const corpo = await req.json().catch(() => ({}));
    apagarPerfil(String(corpo.perfil ?? ''), eu);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return responder(e);
  }
}
