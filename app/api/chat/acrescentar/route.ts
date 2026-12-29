import { NextResponse } from 'next/server';
import { acrescentar, idValido, MAX_ACRESCIMOS } from '@/lib/acrescimos';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Acrescenta uma informação à pergunta que o Lobot está analisando agora: { pedidoId, texto }. Só no pedido aberto
 * pela própria pessoa. Resposta: { ok } ou { ok: false, motivo: 'fechado' | 'limite' }.
 */
export async function POST(req: Request) {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  const c = await req.json().catch(() => ({}));
  const texto = typeof c?.texto === 'string' ? c.texto.trim() : '';
  if (!idValido(c?.pedidoId) || !texto) return NextResponse.json({ ok: false, motivo: 'fechado' });
  const r = acrescentar(c.pedidoId, user.email, texto);
  return NextResponse.json(r === 'ok' ? { ok: true } : { ok: false, motivo: r, max: MAX_ACRESCIMOS });
}
