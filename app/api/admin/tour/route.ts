import { NextResponse } from 'next/server';
import { ehAdmin } from '@/lib/perfis';
import { supabaseServidor } from '@/lib/supabase-server';
import { resetarTour } from '@/lib/tour-servidor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Resetar o tour de um usuário (só perfil admin): { email }. Ele vê o tour de novo no próximo acesso. */
export async function DELETE(req: Request) {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  if (!ehAdmin(user.email)) return NextResponse.json({ erro: 'Só o perfil admin pode resetar o tour.' }, { status: 403 });
  const c = await req.json().catch(() => ({}));
  const alvo = typeof c?.email === 'string' ? c.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+$/.test(alvo)) return NextResponse.json({ erro: 'E-mail inválido.' }, { status: 400 });
  try {
    resetarTour(alvo);
    return NextResponse.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[lobot-chat] resetar tour:', msg);
    return NextResponse.json({ erro: msg }, { status: 400 });
  }
}
