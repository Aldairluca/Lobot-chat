import { NextResponse } from 'next/server';
import { LOJAS } from '@/lib/catalogo';
import { donoDa } from '@/lib/conversas';
import { ehAdmin, lojasDe } from '@/lib/perfis';
import { apagarSkill, criarSkill, editarSkill, RecusaSkill, skillsDe } from '@/lib/skills';
import { limparSkill } from '@/lib/skills-texto';
import { grupoDoUsuario } from '@/lib/sugestoes';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Skills de quem está logado: as próprias e as publicadas para o grupo dele (GET), criar (POST), editar (PUT) e
 * apagar (DELETE). Sempre no e-mail da sessão: o corpo não escolhe o dono.
 */
async function eu(): Promise<string> {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) throw new RecusaSkill('Sessão expirada. Entre de novo.', 401);
  return user.email.toLowerCase();
}

function falhar(e: unknown) {
  if (e instanceof RecusaSkill) return NextResponse.json({ erro: e.message }, { status: e.status });
  const msg = e instanceof Error ? e.message : String(e);
  console.error('[lobot-chat] skills:', msg);
  return NextResponse.json({ erro: 'Não deu certo. Tente de novo.' }, { status: 500 });
}

export async function GET() {
  try {
    const email = await eu();
    const skills = skillsDe(email, grupoDoUsuario(email)).map((s) => ({ ...s, minha: s.dono === email }));
    // Lojas que a pessoa pode escolher ao rodar uma skill (as do perfil dela).
    const lojas = lojasDe(email).map((id) => ({ id, nome: LOJAS[id] ?? `Loja ${id}` }));
    return NextResponse.json({ skills, lojas });
  } catch (e) {
    return falhar(e);
  }
}

export async function POST(req: Request) {
  try {
    const email = await eu();
    const c = await req.json().catch(() => ({}));
    // Conversa de origem só se for da própria pessoa (é só uma referência).
    const origem = typeof c?.conversaOrigem === 'string' && donoDa(c.conversaOrigem) === email ? c.conversaOrigem : null;
    return NextResponse.json({ skill: criarSkill(email, limparSkill(c ?? {}), origem) });
  } catch (e) {
    return falhar(e);
  }
}

export async function PUT(req: Request) {
  try {
    const email = await eu();
    const c = await req.json().catch(() => ({}));
    if (typeof c?.id !== 'string') throw new RecusaSkill('Skill não encontrada.', 404);
    return NextResponse.json({ skill: editarSkill(c.id, email, limparSkill(c)) });
  } catch (e) {
    return falhar(e);
  }
}

export async function DELETE(req: Request) {
  try {
    const email = await eu();
    const c = await req.json().catch(() => ({}));
    if (typeof c?.id !== 'string') throw new RecusaSkill('Skill não encontrada.', 404);
    apagarSkill(c.id, email, ehAdmin(email));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return falhar(e);
  }
}
