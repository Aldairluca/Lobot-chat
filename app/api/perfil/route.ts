import { NextResponse } from 'next/server';
import { especialistaDe, sessoesDoUsuario } from '@/lib/lobot';
import { ehAdmin } from '@/lib/perfis';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Especialista do perfil do usuário logado, para o topo do chat, e se ele pode abrir a tela de usuários.
 * Também já deixa as sessões do Lobot abertas.
 */
export async function GET() {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });

  const admin = ehAdmin(user.email);
  try {
    const sessoes = await sessoesDoUsuario(user.email);
    // Ferramentas liberadas para o perfil: a tela só sugere perguntas que ele consegue fazer.
    const ferramentas = [...new Set(sessoes.flatMap((s) => s.ferramentas.map((f) => f.original)))];
    return NextResponse.json({ especialista: especialistaDe(sessoes), admin, ferramentas });
  } catch (e) {
    // Sem perfil no Lobot: o topo fica sem o especialista; o erro aparece quando a pessoa perguntar.
    console.error('[lobot-chat] perfil:', e instanceof Error ? e.message : String(e));
    return NextResponse.json({ especialista: null, admin, ferramentas: [] });
  }
}
