import { NextResponse } from 'next/server';
import { apagarSolto, bytesDo, lerArquivo } from '@/lib/arquivos';
import { idArquivoValido } from '@/lib/arquivos-texto';
import { ehAdmin } from '@/lib/perfis';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function email(): Promise<string | null> {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  return user?.email?.toLowerCase() ?? null;
}

/** Abre o anexo: só o dono ou o admin. Foto e PDF abrem no navegador; planilha e texto baixam. */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const quem = await email();
  if (!quem) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  const a = idArquivoValido(params.id) ? lerArquivo(params.id) : null;
  const b = a && (a.dono === quem || ehAdmin(quem)) ? bytesDo(a.id) : null;
  if (!a || !b) return NextResponse.json({ erro: 'Arquivo não encontrado.' }, { status: 404 });
  const abre = a.tipo === 'imagem' || a.tipo === 'pdf';
  return new NextResponse(new Uint8Array(b), {
    headers: {
      'Content-Type': a.mime,
      'Content-Length': String(b.length),
      'Content-Disposition': `${abre ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.nome)}`,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=3600',
    },
  });
}

/** Tira um anexo que ainda não foi enviado. */
export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const quem = await email();
  if (!quem) return NextResponse.json({ erro: 'Sessão expirada. Entre de novo.' }, { status: 401 });
  return NextResponse.json({ ok: idArquivoValido(params.id) && apagarSolto(params.id, quem) });
}
