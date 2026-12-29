import { NextResponse } from 'next/server';
import { lerConversa } from '@/lib/conversas';
import { gerarRascunho } from '@/lib/skills-gerar';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

/** Rascunho de skill a partir de uma conversa da própria pessoa: { conversaId }. Não salva nada. */
export async function POST(req: Request) {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  const email = user?.email?.toLowerCase();
  if (!email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  const c = await req.json().catch(() => ({}));
  const conversa = typeof c?.conversaId === 'string' ? lerConversa(c.conversaId) : null;
  if (!conversa || conversa.usuario !== email) return NextResponse.json({ erro: 'Conversa não encontrada.' }, { status: 404 });
  const r = await gerarRascunho(conversa.mensagens);
  if (!r) return NextResponse.json({ erro: 'Esta conversa ainda não tem respostas com dados do CISS para virar skill.' }, { status: 400 });
  return NextResponse.json(r);
}
