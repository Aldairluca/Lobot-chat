'use client';
/** Fotos e arquivos no chat: subir (com a foto reduzida antes), etiquetas do que vai na pergunta e anexos na conversa. */
import { LADO_MAX_FOTO, MAX_BYTES, tamanhoLegivel, type AnexoInfo, type TipoArquivo } from '@/lib/arquivos-texto';

/** Anexo na fila da pergunta: subindo (sem id) ou pronto (com id). */
export interface AnexoPendente {
  chave: string;
  nome: string;
  tipo?: TipoArquivo;
  id?: string;
  /** Miniatura local (só foto). */
  previa?: string;
}

const ICONE: Record<TipoArquivo, string> = { imagem: '🖼️', pdf: '📄', planilha: '📊', texto: '📝' };

/** Reduz a foto (lado maior LADO_MAX_FOTO, JPEG). Se não der, manda a original. */
async function reduzirFoto(f: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return f;
  try {
    const img = await createImageBitmap(f);
    const escala = Math.min(1, LADO_MAX_FOTO / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * escala);
    c.height = Math.round(img.height * escala);
    const ctx = c.getContext('2d');
    if (!ctx) return f;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.85));
    return b && b.size < f.size ? b : f;
  } catch {
    return f;
  }
}

/** Sobe um arquivo. Devolve o anexo ou a mensagem de erro para mostrar. */
export async function subirArquivo(f: File): Promise<AnexoInfo | { erro: string }> {
  const foto = f.type.startsWith('image/');
  const corpo = foto ? await reduzirFoto(f) : f;
  if (corpo.size > MAX_BYTES) return { erro: `"${f.name}" tem ${tamanhoLegivel(corpo.size)}. O limite é ${tamanhoLegivel(MAX_BYTES)}.` };
  // Foto reduzida vira .jpg; print colado vem sem nome útil.
  let nome = f.name || 'imagem.png';
  if (corpo !== f) nome = `${nome.replace(/\.[^.]+$/, '') || 'foto'}.jpg`;
  const fd = new FormData();
  fd.append('arquivo', corpo, nome);
  try {
    const r = await fetch('/api/arquivos', { method: 'POST', body: fd });
    const d = await r.json().catch(() => ({}));
    if (!r.ok || !d.id) return { erro: d.erro || `Não consegui subir "${f.name}".` };
    return d as AnexoInfo;
  } catch {
    return { erro: `Não consegui subir "${f.name}". Tente de novo.` };
  }
}

/** Etiquetas dos anexos da pergunta que está sendo escrita (acima do campo). */
export function EtiquetasAnexo({ anexos, onTirar }: { anexos: AnexoPendente[]; onTirar: (chave: string) => void }) {
  if (!anexos.length) return null;
  return (
    <div className="mx-auto mb-2 flex max-w-4xl flex-wrap gap-2">
      {anexos.map((a) => (
        <span
          key={a.chave}
          className={`flex max-w-[16rem] items-center gap-1.5 rounded-lg border border-zinc-300 bg-zinc-50 py-1 pl-1.5 pr-2 text-sm dark:border-zinc-700 dark:bg-zinc-800 ${a.id ? '' : 'animate-pulse'}`}
        >
          {a.previa ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={a.previa} alt="" className="h-7 w-7 rounded object-cover" />
          ) : (
            <span aria-hidden>{a.tipo ? ICONE[a.tipo] : '📎'}</span>
          )}
          <span className="truncate" title={a.nome}>
            {a.id ? a.nome : `Subindo ${a.nome}…`}
          </span>
          <button type="button" onClick={() => onTirar(a.chave)} aria-label={`Tirar ${a.nome}`} className="shrink-0 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200">
            ✕
          </button>
        </span>
      ))}
    </div>
  );
}

/** Anexos de uma pergunta já enviada: miniatura da foto ou nome do arquivo; clicar abre. */
export function AnexosDaMensagem({ arquivos }: { arquivos?: AnexoInfo[] }) {
  if (!arquivos?.length) return null;
  return (
    <div className="mb-1 flex flex-wrap justify-end gap-2">
      {arquivos.map((a) => (
        <a key={a.id} href={`/api/arquivos/${a.id}`} target="_blank" rel="noopener noreferrer" title={a.nome}>
          {a.tipo === 'imagem' ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/api/arquivos/${a.id}`} alt={a.nome} className="h-24 max-w-[12rem] rounded-xl border border-zinc-200 object-cover dark:border-zinc-700" />
          ) : (
            <span className="flex max-w-[16rem] items-center gap-1.5 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">
              <span aria-hidden>{ICONE[a.tipo]}</span>
              <span className="truncate">{a.nome}</span>
            </span>
          )}
        </a>
      ))}
    </div>
  );
}
