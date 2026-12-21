import { NextResponse } from 'next/server';
import { ehAdmin } from '@/lib/perfis';
import { contarClique, grupoDoUsuario } from '@/lib/sugestoes';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Conta um clique numa sugestão. Só incrementa o contador; não dá acesso a mais nada da sugestão. */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  try {
    const grupo = grupoDoUsuario(user.email);
    const ok = grupo ? contarClique(params.id, grupo, ehAdmin(user.email)) : false;
    return NextResponse.json({ ok });
  } catch {
    return NextResponse.json({ ok: false });
  }
}
