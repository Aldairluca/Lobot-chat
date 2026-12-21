/**
 * Próximas perguntas (só perfil admin): liga/desliga por especialista, chips mais clicados nos últimos 30 dias e o
 * teste de ponta a ponta (uma conversa curta respondida como o especialista, pelo mesmo caminho do chat).
 */
import { NextResponse } from 'next/server';
import { responder, type Mensagem } from '@/lib/chat';
import { LOJAS } from '@/lib/catalogo';
import type { Fonte } from '@/lib/fontes';
import { nomeDoGrupo } from '@/lib/grupos';
import { ehAdmin, perfisCompletos, usuarioParaTestar } from '@/lib/perfis';
import { PRIMEIRO_CHIP } from '@/lib/proximas';
import { configProximas, ligarProximas, maisClicados } from '@/lib/proximas-servidor';
import { supabaseServidor } from '@/lib/supabase-server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

class Recusa extends Error {
  constructor(msg: string, public status = 400) {
    super(msg);
  }
}

async function admin(): Promise<string> {
  const {
    data: { user },
  } = await supabaseServidor().auth.getUser();
  if (!user?.email) throw new Recusa('Sessão expirada. Entre de novo.', 401);
  if (!ehAdmin(user.email)) throw new Recusa('Só o perfil admin pode mexer nas próximas perguntas.', 403);
  return user.email.toLowerCase();
}

function falhar(e: unknown) {
  if (e instanceof Recusa) return NextResponse.json({ erro: e.message }, { status: e.status });
  const msg = e instanceof Error ? e.message : String(e);
  console.error('[lobot-chat] próximas perguntas (admin):', msg);
  return NextResponse.json({ erro: msg }, { status: 400 });
}

export async function GET() {
  try {
    await admin();
    return NextResponse.json({ config: configProximas(), maisClicados: maisClicados(30) });
  } catch (e) {
    return falhar(e);
  }
}

/** Liga/desliga: { grupo, ativo }. */
export async function PUT(req: Request) {
  try {
    const eu = await admin();
    const c = await req.json().catch(() => ({}));
    const grupo = typeof c?.grupo === 'string' ? c.grupo.trim() : '';
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(grupo)) throw new Recusa('Especialista inválido.');
    ligarProximas(grupo, c.ativo === true, eu);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return falhar(e);
  }
}

/** Palavras que indicam uma sugestão fora do acesso do perfil (checagem simples, para o admin conferir). */
function foraDoAcesso(perfil: ReturnType<typeof perfisCompletos>[number] | undefined): RegExp[] {
  if (!perfil) return [];
  const r: RegExp[] = [];
  if (!perfil.ver_faturamento) r.push(/fatur|R\$|valor|venda l[ií]quida|venda bruta|receita|ticket/i);
  if (!perfil.ver_margem) r.push(/margem|lucr|custo/i);
  if (!perfil.ver_vendedores) r.push(/ranking|por vendedor|vendedores/i);
  if (!perfil.ver_desconto) r.push(/desconto/i);
  const outras = Object.entries(LOJAS).filter(([id]) => !perfil.lojas.includes(Number(id))).map(([, nome]) => nome);
  if (outras.length) r.push(new RegExp(`\\b(${outras.join('|')}|outra loja|outras lojas|todas as lojas)\\b`, 'i'));
  return r;
}

/**
 * Teste: { grupo, perguntas: string[] } (até 4; "→ primeiro chip" clica no primeiro chip da resposta anterior).
 * Responde como um perfil do grupo, sem salvar conversa, e devolve para cada resposta o texto, os chips, se o bloco
 * <proximas> vazou no texto e as sugestões suspeitas de estar fora do acesso.
 */
export async function POST(req: Request) {
  try {
    await admin();
    const c = await req.json().catch(() => ({}));
    const grupo = typeof c?.grupo === 'string' ? c.grupo : '';
    const perguntas: string[] = (Array.isArray(c?.perguntas) ? c.perguntas : []).map(String).filter((p: string) => p.trim()).slice(0, 4);
    if (!perguntas.length) throw new Recusa('Informe ao menos uma pergunta.');
    const alvo = usuarioParaTestar(grupo);
    if (!alvo) throw new Recusa(`Não há nenhum perfil do grupo "${nomeDoGrupo(grupo)}" no perfis.yaml para testar.`);
    const regras = foraDoAcesso(perfisCompletos().find((p) => p.perfil === alvo.perfil));

    const conversa: Mensagem[] = [];
    const resultados: {
      pergunta: string;
      texto: string;
      erro: boolean;
      ferramentas: string[];
      proximas: string[];
      vazou: boolean;
      suspeitas: string[];
      fontes: Fonte[];
    }[] = [];
    let comDados = 0;
    for (const p of perguntas) {
      const anterior = resultados[resultados.length - 1];
      const pergunta = p.trim() === PRIMEIRO_CHIP ? anterior?.proximas[0] : p.trim();
      if (!pergunta) {
        resultados.push({ pergunta: `${PRIMEIRO_CHIP} (a resposta anterior não teve chips)`, texto: '', erro: true, ferramentas: [], proximas: [], vazou: false, suspeitas: [], fontes: [] });
        continue;
      }
      conversa.push({ papel: 'usuario', texto: pergunta });
      const r = await responder(alvo.usuario, conversa, { proximas: true, respostasComDadosAntes: comDados });
      conversa.push({ papel: 'lobot', texto: r.texto });
      if (!r.erro && r.ferramentas?.length) comDados++;
      const proximas = r.proximas ?? [];
      resultados.push({
        pergunta,
        texto: r.texto,
        erro: !!r.erro,
        ferramentas: [...new Set(r.ferramentas ?? [])],
        proximas,
        vazou: /<\/?proximas>/i.test(r.texto),
        suspeitas: proximas.filter((x) => regras.some((re) => re.test(x))),
        fontes: r.fontes ?? [],
      });
    }
    return NextResponse.json({ perfil: alvo.perfil, resultados });
  } catch (e) {
    return falhar(e);
  }
}
