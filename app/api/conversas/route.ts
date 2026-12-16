import { NextResponse } from 'next/server';
import { listarConversas } from '@/lib/conversas';
import { ehAdmin } from '@/lib/perfis';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Conversas do usuário logado. O admin pode pedir as de outra pessoa com ?usuario=email. */
export async function GET(req: Request) {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });

  const pedido = new URL(req.url).searchParams.get('usuario')?.trim().toLowerCase();
  const eu = user.email.toLowerCase();
  if (pedido && pedido !== eu && !ehAdmin(eu)) {
    return NextResponse.json({ erro: 'Só o perfil admin pode ver conversas de outras pessoas.' }, { status: 403 });
  }
  try {
    return NextResponse.json({ conversas: listarConversas(pedido || eu) });
  } catch (e) {
    console.error('[lobot-chat] conversas:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ erro: 'Não consegui ler as conversas salvas.' }, { status: 500 });
  }
}
