'use client';
/**
 * Tour guiado (componente próprio, sem biblioteca): fundo escurecido com o elemento do passo recortado e um balão
 * com "1 de N", Voltar/Próximo e Pular tour. Setas navegam, Esc pula. Os passos vêm de lib/tour.ts.
 *
 * O fundo não bloqueia cliques: quem clicar num card ou começar a digitar fecha o tour pela própria tela (page.tsx).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PASSOS_TOUR, type PassoTour, type PosicaoTour } from '@/lib/tour';

const MARGEM = 8;
const ESPACO = 12;
const FOLGA = 6;

interface PassoNaTela {
  passo: PassoTour;
  seletor: string | null;
  texto: string;
  posicao: PosicaoTour;
}

function visivel(seletor: string): Element | null {
  const el = document.querySelector(seletor);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? el : null;
}

/** Passos que dá para mostrar agora: troca para a versão de celular ou pula quando o elemento não está na tela. */
function passosNaTela(): PassoNaTela[] {
  const lista: PassoNaTela[] = [];
  for (const p of PASSOS_TOUR) {
    if (p.seletor === null) {
      lista.push({ passo: p, seletor: null, texto: p.texto, posicao: 'abaixo' });
    } else if (visivel(p.seletor)) {
      lista.push({ passo: p, seletor: p.seletor, texto: p.texto, posicao: p.posicao ?? 'abaixo' });
    } else if (p.seletorCelular && visivel(p.seletorCelular)) {
      lista.push({ passo: p, seletor: p.seletorCelular, texto: p.textoCelular ?? p.texto, posicao: p.posicaoCelular ?? p.posicao ?? 'abaixo' });
    }
  }
  return lista;
}

interface Caixa {
  top: number;
  left: number;
  width: number;
  height: number;
}

function limitar(v: number, min: number, max: number) {
  return Math.max(min, Math.min(v, max));
}

/** Lugar do balão: o lado preferido se couber, senão abaixo, acima ou à direita; sem nenhum, no pé da tela. */
export function posicionar(alvo: Caixa | null, w: number, h: number, pref: PosicaoTour): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  if (!alvo) return { top: Math.max(MARGEM, (vh - h) / 2), left: Math.max(MARGEM, (vw - w) / 2) };
  const centroX = limitar(alvo.left + alvo.width / 2 - w / 2, MARGEM, vw - w - MARGEM);
  const baixo = alvo.top + alvo.height;
  const direita = alvo.left + alvo.width;
  const ordem: PosicaoTour[] = [pref, 'abaixo', 'acima', 'direita'];
  for (const lado of ordem) {
    if (lado === 'abaixo' && baixo + ESPACO + h <= vh - MARGEM) return { top: baixo + ESPACO, left: centroX };
    if (lado === 'acima' && alvo.top - ESPACO - h >= MARGEM) return { top: alvo.top - ESPACO - h, left: centroX };
    if (lado === 'direita' && direita + ESPACO + w <= vw - MARGEM) return { top: limitar(alvo.top, MARGEM, vh - h - MARGEM), left: direita + ESPACO };
  }
  return { top: Math.max(MARGEM, vh - h - MARGEM), left: centroX };
}

export function Tour({ aberto, onFechar }: { aberto: boolean; onFechar: () => void }) {
  const [passos, setPassos] = useState<PassoNaTela[]>([]);
  const [i, setI] = useState(0);
  const [alvo, setAlvo] = useState<Caixa | null>(null);
  const [lugar, setLugar] = useState<{ top: number; left: number } | null>(null);
  const balao = useRef<HTMLDivElement>(null);
  const proximo = useRef<HTMLButtonElement>(null);

  // Ao abrir: monta a lista com o que está na tela agora e volta para o primeiro passo.
  useEffect(() => {
    if (!aberto) return;
    const lista = passosNaTela();
    if (lista.length === 0) return onFechar();
    setPassos(lista);
    setI(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  const atual = aberto ? passos[i] : undefined;

  const medir = useCallback(() => {
    if (!atual?.seletor) return setAlvo(null);
    const el = document.querySelector(atual.seletor);
    if (!el) return setAlvo(null);
    const r = el.getBoundingClientRect();
    setAlvo({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [atual]);

  // Leva o elemento para a tela e acompanha rolagem e mudança de tamanho.
  useEffect(() => {
    if (!atual) return;
    setLugar(null);
    if (atual.seletor) document.querySelector(atual.seletor)?.scrollIntoView({ block: 'nearest' });
    medir();
    window.addEventListener('resize', medir);
    window.addEventListener('scroll', medir, true);
    return () => {
      window.removeEventListener('resize', medir);
      window.removeEventListener('scroll', medir, true);
    };
  }, [atual, medir]);

  // Posiciona o balão depois de saber o tamanho dele.
  useLayoutEffect(() => {
    if (!atual || !balao.current) return;
    const r = balao.current.getBoundingClientRect();
    const caixa = alvo && { top: alvo.top - FOLGA, left: alvo.left - FOLGA, width: alvo.width + 2 * FOLGA, height: alvo.height + 2 * FOLGA };
    setLugar(posicionar(caixa, r.width, r.height, atual.posicao));
  }, [atual, alvo]);

  useEffect(() => {
    if (atual) proximo.current?.focus({ preventScroll: true });
  }, [atual]);

  const avancar = useCallback(() => {
    if (i >= passos.length - 1) onFechar();
    else setI(i + 1);
  }, [i, passos.length, onFechar]);
  const voltar = useCallback(() => setI((v) => Math.max(0, v - 1)), []);

  useEffect(() => {
    if (!atual) return;
    function tecla(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onFechar();
        return;
      }
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        avancar();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        voltar();
      }
    }
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [atual, avancar, voltar, onFechar]);

  if (!atual) return null;
  const ultimo = i === passos.length - 1;

  return (
    <>
      {alvo ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-40 rounded-xl ring-2 ring-lobato transition-all duration-200"
          style={{
            top: alvo.top - FOLGA,
            left: alvo.left - FOLGA,
            width: alvo.width + 2 * FOLGA,
            height: alvo.height + 2 * FOLGA,
            boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.55)',
          }}
        />
      ) : (
        <div aria-hidden className="pointer-events-none fixed inset-0 z-40 bg-black/55" />
      )}
      <div
        ref={balao}
        role="dialog"
        aria-labelledby="tour-titulo"
        aria-describedby="tour-texto"
        className="fixed z-50 rounded-2xl border border-zinc-200 bg-white p-4 text-left shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
        style={{
          width: `min(22rem, calc(100vw - ${2 * MARGEM}px))`,
          top: lugar?.top ?? 0,
          left: lugar?.left ?? 0,
          visibility: lugar ? 'visible' : 'hidden',
        }}
      >
        <p className="text-xs font-medium text-zinc-400 dark:text-zinc-500">
          {i + 1} de {passos.length}
        </p>
        <h2 id="tour-titulo" className="mt-1 text-base font-semibold">
          {atual.passo.titulo}
        </h2>
        <p id="tour-texto" className="mt-1.5 text-sm text-zinc-600 dark:text-zinc-300">
          {atual.texto}
        </p>
        <div className="mt-4 flex items-center gap-2">
          {!ultimo && (
            <button onClick={onFechar} className="mr-auto text-sm text-zinc-500 underline-offset-2 hover:underline dark:text-zinc-400">
              Pular tour
            </button>
          )}
          {ultimo && <span className="mr-auto" />}
          {i > 0 && (
            <button
              onClick={voltar}
              className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm hover:border-lobato dark:border-zinc-700"
            >
              Voltar
            </button>
          )}
          <button
            ref={proximo}
            onClick={avancar}
            className="rounded-lg bg-lobato px-4 py-1.5 text-sm font-medium text-white hover:bg-lobato-escuro"
          >
            {atual.passo.botao ?? (ultimo ? 'Começar' : 'Próximo')}
          </button>
        </div>
      </div>
    </>
  );
}
