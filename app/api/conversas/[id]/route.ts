import { NextResponse } from 'next/server';
import { apagarConversa, donoDa, lerConversa } from '@/lib/conversas';
import { semSql } from '@/lib/fontes';
import { ehAdmin } from '@/lib/perfis';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function eu(): Promise<string | null> {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  return user?.email?.toLowerCase() ?? null;
}

const naoAchei = () => NextResponse.json({ erro: 'Conversa não encontrada.' }, { status: 404 });

/** Mensagens de uma conversa: do próprio dono, ou de qualquer um para o admin. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const email = await eu();
  if (!email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  const c = lerConversa(params.id);
  const admin = ehAdmin(email);
  if (!c || (c.usuario !== email && !admin)) return naoAchei();
  // SQL e parâmetros brutos das consultas só para o admin.
  return NextResponse.json(admin ? c : { ...c, mensagens: c.mensagens.map((m) => (m.fontes ? { ...m, fontes: semSql(m.fontes) } : m)) });
}

/** Apaga uma conversa. Só o dono apaga (o admin só lê). */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const email = await eu();
  if (!email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  if (donoDa(params.id) !== email) return naoAchei();
  apagarConversa(params.id);
  return NextResponse.json({ ok: true });
}
