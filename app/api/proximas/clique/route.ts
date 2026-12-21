import { NextResponse } from 'next/server';
import { ehAdmin } from '@/lib/perfis';
import { registrarCliqueProxima } from '@/lib/proximas-servidor';
import { grupoDoUsuario } from '@/lib/sugestoes';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Clique num chip de próxima pergunta, sempre gravado no nome de quem está logado (o corpo não escolhe o usuário).
 * No teste do admin (comoGrupo), o clique conta para o especialista testado.
 */
export async function POST(req: Request) {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  try {
    const c = await req.json().catch(() => ({}));
    const texto = typeof c?.texto === 'string' ? c.texto : '';
    const comoGrupo = typeof c?.comoGrupo === 'string' && c.comoGrupo && ehAdmin(user.email) ? c.comoGrupo : null;
    const grupo = comoGrupo ?? grupoDoUsuario(user.email);
    if (grupo && texto.trim()) registrarCliqueProxima(user.email, grupo, texto);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[lobot-chat] clique em próxima pergunta:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ ok: false });
  }
}
