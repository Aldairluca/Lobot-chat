import { NextResponse } from 'next/server';
import { RecusaArquivo, salvarArquivo } from '@/lib/arquivos';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Sobe um anexo (form-data, campo "arquivo"). Fica no servidor, solto, até ir numa pergunta; sem isso some em 24 h.
 * Resposta: { id, nome, tipo } ou { erro }.
 */
export async function POST(req: Request) {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  let arquivo: File | null = null;
  try {
    const f = (await req.formData()).get('arquivo');
    if (f instanceof File) arquivo = f;
  } catch {
    /* corpo inválido */
  }
  if (!arquivo) return NextResponse.json({ erro: 'Nenhum arquivo recebido.' }, { status: 400 });
  try {
    const info = await salvarArquivo(user.email, arquivo.name, Buffer.from(await arquivo.arrayBuffer()));
    return NextResponse.json(info);
  } catch (e) {
    if (e instanceof RecusaArquivo) return NextResponse.json({ erro: e.message }, { status: 400 });
    console.error('[lobot-chat] erro ao guardar arquivo:', e);
    return NextResponse.json({ erro: 'Não consegui guardar o arquivo. Tente de novo.' }, { status: 500 });
  }
}
