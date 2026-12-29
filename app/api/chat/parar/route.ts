import { NextResponse } from 'next/server';
import { idValido, pararPedido } from '@/lib/acrescimos';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Para a análise em andamento: { pedidoId }. Só no pedido aberto pela própria pessoa.
 * Resposta: { ok: true } (parou; nada é salvo) ou { ok: false } (a resposta já estava pronta).
 */
export async function POST(req: Request) {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  const c = await req.json().catch(() => ({}));
  if (!idValido(c?.pedidoId)) return NextResponse.json({ ok: false });
  return NextResponse.json({ ok: pararPedido(c.pedidoId, user.email) });
}
