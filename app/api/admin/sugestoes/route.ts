/**
 * Perguntas sugeridas da tela inicial (só perfil admin): listar todas, criar, editar, ativar/desativar, apagar e
 * reordenar. Cada mudança entra no histórico dos especialistas.
 */
import { NextResponse } from 'next/server';
import { GRUPOS, grupoDoPerfil, ICONES } from '@/lib/grupos';
import { listarHistorico } from '@/lib/historico';
import { ehAdmin, perfisCompletos } from '@/lib/perfis';
import { apagarSugestao, criarSugestao, editarSugestao, moverSugestao, todasAsSugestoes, type DadosSugestao } from '@/lib/sugestoes';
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
  if (!ehAdmin(user.email)) throw new Recusa('Só o perfil admin pode mexer nas sugestões.', 403);
  return user.email.toLowerCase();
}

function responder(e: unknown) {
  if (e instanceof Recusa) return NextResponse.json({ erro: e.message }, { status: e.status });
  const msg = e instanceof Error ? e.message : String(e);
  console.error('[lobot-chat] sugestões:', msg);
  return NextResponse.json({ erro: msg }, { status: 400 });
}

function lerDados(c: Record<string, unknown>): DadosSugestao {
  return {
    especialista: String(c.especialista ?? '').trim(),
    titulo: String(c.titulo ?? ''),
    pergunta: String(c.pergunta ?? ''),
    icone: typeof c.icone === 'string' && c.icone ? c.icone : null,
    ativo: c.ativo !== false,
  };
}

const idDe = (c: Record<string, unknown>) => {
  const id = typeof c.id === 'string' ? c.id : '';
  if (!id) throw new Recusa('Sugestão não informada.');
  return id;
};

/** Sugestões, grupos (com aviso de grupo sem perfil, que não dá para testar) e histórico das sugestões. */
export async function GET() {
  try {
    await admin();
    const perfis = perfisCompletos().map((p) => p.perfil);
    const comPerfil = new Set(perfis.map(grupoDoPerfil));
    const extras = [...comPerfil].filter((g) => !GRUPOS.some((x) => x.id === g)).map((id) => ({ id, nome: id }));
    const grupos = [...GRUPOS, ...extras].map((g) => ({ ...g, temPerfil: comPerfil.has(g.id) }));
    const historico = listarHistorico(undefined, 300).filter((h) => h.perfil.startsWith('sugestões/'));
    return NextResponse.json({ sugestoes: todasAsSugestoes(), grupos, icones: Object.keys(ICONES), historico });
  } catch (e) {
    return responder(e);
  }
}

export async function POST(req: Request) {
  try {
    const eu = await admin();
    const c = await req.json().catch(() => ({}));
    return NextResponse.json({ sugestao: criarSugestao(lerDados(c), eu) });
  } catch (e) {
    return responder(e);
  }
}

export async function PUT(req: Request) {
  try {
    const eu = await admin();
    const c = await req.json().catch(() => ({}));
    return NextResponse.json({ sugestao: editarSugestao(idDe(c), lerDados(c), eu) });
  } catch (e) {
    return responder(e);
  }
}

/** Reordenar: { id, direcao: 'subir' | 'descer' }. */
export async function PATCH(req: Request) {
  try {
    const eu = await admin();
    const c = await req.json().catch(() => ({}));
    if (c.direcao !== 'subir' && c.direcao !== 'descer') throw new Recusa('Direção inválida.');
    moverSugestao(idDe(c), c.direcao, eu);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return responder(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const eu = await admin();
    const c = await req.json().catch(() => ({}));
    apagarSugestao(idDe(c), eu);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return responder(e);
  }
}
