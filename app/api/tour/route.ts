import { NextResponse } from 'next/server';
import { supabaseServidor } from '@/lib/supabase-server';
import { deveMostrarTour, marcarTourVisto } from '@/lib/tour-servidor';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Tour guiado do usuário logado. GET: deve mostrar? POST: concluiu ou pulou (grava a versão atual).
 * Sempre no e-mail da sessão: o corpo da requisição não escolhe o usuário.
 */
async function email(): Promise<string | null> {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  return user?.email ?? null;
}

export async function GET() {
  const eu = await email();
  if (!eu) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  try {
    return NextResponse.json({ mostrar: deveMostrarTour(eu) });
  } catch (e) {
    console.error('[lobot-chat] tour:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ mostrar: false });
  }
}

export async function POST() {
  const eu = await email();
  if (!eu) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  try {
    marcarTourVisto(eu);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[lobot-chat] tour:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ ok: false });
  }
}
