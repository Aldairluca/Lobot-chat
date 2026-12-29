import { NextResponse } from 'next/server';
import { GRUPOS } from '@/lib/grupos';
import { ehAdmin } from '@/lib/perfis';
import { publicarSkill, RecusaSkill, todasAsSkills } from '@/lib/skills';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Skills de todo mundo (só perfil admin): ver todas (GET) e publicar para um especialista (PUT { id, grupo|null }). */
async function admin(): Promise<void> {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) throw new RecusaSkill('Sessão expirada. Entre de novo.', 401);
  if (!ehAdmin(user.email)) throw new RecusaSkill('Só o perfil admin pode ver as skills de todos.', 403);
}

function falhar(e: unknown) {
  if (e instanceof RecusaSkill) return NextResponse.json({ erro: e.message }, { status: e.status });
  console.error('[lobot-chat] skills (admin):', e instanceof Error ? e.message : String(e));
  return NextResponse.json({ erro: 'Não deu certo. Tente de novo.' }, { status: 500 });
}

export async function GET() {
  try {
    await admin();
    return NextResponse.json({ skills: todasAsSkills() });
  } catch (e) {
    return falhar(e);
  }
}

export async function PUT(req: Request) {
  try {
    await admin();
    const c = await req.json().catch(() => ({}));
    if (typeof c?.id !== 'string') throw new RecusaSkill('Skill não encontrada.', 404);
    const grupo = c.grupo === null || c.grupo === '' ? null : String(c.grupo);
    if (grupo && !GRUPOS.some((g) => g.id === grupo)) throw new RecusaSkill('Especialista inválido.');
    publicarSkill(c.id, grupo);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return falhar(e);
  }
}
