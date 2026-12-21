import { NextResponse } from 'next/server';
import { primeiroNome } from '@/lib/nome';
import { grupoDoUsuario, sugestoesAtivas } from '@/lib/sugestoes';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Primeiro nome para a saudação e as sugestões ATIVAS do grupo da própria pessoa (nunca de outro grupo). */
export async function GET() {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  const nome = primeiroNome(user.email);
  try {
    const grupo = grupoDoUsuario(user.email);
    return NextResponse.json({ nome, sugestoes: grupo ? sugestoesAtivas(grupo) : [] });
  } catch (e) {
    console.error('[lobot-chat] sugestões:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ nome, sugestoes: [] });
  }
}
