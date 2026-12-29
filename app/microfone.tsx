'use client';
/**
 * Botão de microfone do campo de pergunta: fala → texto, com o reconhecimento de voz do próprio navegador (Web Speech
 * API, em português). O texto vai para o campo, para a pessoa conferir antes de enviar; nunca envia sozinho.
 *
 * Só aparece onde funciona: navegador com reconhecimento de voz (Chrome, Edge, Safari; o Firefox não tem) e site
 * seguro (HTTPS ou localhost; em http:// pelo IP o navegador bloqueia o microfone).
 * No Chrome/Edge o áudio é transcrito pelo Google; no Safari, pela Apple. Nenhum dado do CISS vai junto.
 */
import { useEffect, useRef, useState } from 'react';

// Tipos mínimos: o TypeScript não traz os da Web Speech API.
interface ResultadoVoz {
  isFinal: boolean;
  0: { transcript: string };
}
interface EventoVoz {
  resultIndex: number;
  results: ArrayLike<ResultadoVoz>;
}
interface Reconhecedor {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: EventoVoz) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type ConstrutorReconhecedor = new () => Reconhecedor;

function construtor(): ConstrutorReconhecedor | null {
  if (typeof window === 'undefined' || !window.isSecureContext) return null;
  const w = window as unknown as { SpeechRecognition?: ConstrutorReconhecedor; webkitSpeechRecognition?: ConstrutorReconhecedor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERROS: Record<string, string> = {
  'not-allowed': 'O microfone está bloqueado. Libere o microfone para este site nas permissões do navegador.',
  'service-not-allowed': 'O navegador não liberou o reconhecimento de voz neste site.',
  'no-speech': 'Não ouvi nada. Clique no microfone e fale de novo.',
  'audio-capture': 'Nenhum microfone encontrado neste aparelho.',
  network: 'O reconhecimento de voz precisa de internet e não conseguiu se conectar.',
};

/**
 * texto: o que já está no campo quando a pessoa começa a falar; onTexto recebe o campo inteiro (o que já havia + a
 * fala), atualizado enquanto ela fala.
 */
export function BotaoMicrofone({
  texto,
  onTexto,
  onErro,
  desabilitado,
  sinalParar,
}: {
  texto: string;
  onTexto: (t: string) => void;
  onErro: (msg: string | null) => void;
  desabilitado?: boolean;
  /** Muda a cada envio: para de ouvir, para a fala não voltar ao campo já limpo. */
  sinalParar?: number;
}) {
  const [disponivel, setDisponivel] = useState(false);
  const [ouvindo, setOuvindo] = useState(false);
  const rec = useRef<Reconhecedor | null>(null);

  // Só no navegador (no servidor não há window): decide se o botão aparece.
  useEffect(() => setDisponivel(construtor() !== null), []);
  useEffect(() => () => rec.current?.abort(), []);
  // Pergunta enviada ou informação acrescentada: para de ouvir, para a fala não voltar ao campo já limpo.
  useEffect(() => {
    if (desabilitado) rec.current?.abort();
  }, [desabilitado]);
  useEffect(() => {
    rec.current?.abort();
  }, [sinalParar]);

  function parar() {
    rec.current?.stop();
  }

  function comecar() {
    const C = construtor();
    if (!C) return;
    onErro(null);
    const base = texto.trim();
    let finais = '';
    const r = new C();
    r.lang = 'pt-BR';
    r.continuous = true;
    r.interimResults = true;
    r.onresult = (e) => {
      let parcial = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finais += t;
        else parcial += t;
      }
      const fala = (finais + parcial).replace(/\s+/g, ' ').trim();
      onTexto([base, fala].filter(Boolean).join(' '));
    };
    r.onerror = (e) => {
      if (e.error !== 'aborted') onErro(ERROS[e.error] ?? 'Não consegui usar o microfone. Tente de novo.');
    };
    r.onend = () => {
      setOuvindo(false);
      rec.current = null;
    };
    rec.current = r;
    try {
      r.start();
      setOuvindo(true);
    } catch {
      rec.current = null;
      onErro('Não consegui usar o microfone. Tente de novo.');
    }
  }

  if (!disponivel) return null;
  return (
    <button
      type="button"
      onClick={ouvindo ? parar : comecar}
      disabled={desabilitado && !ouvindo}
      aria-pressed={ouvindo}
      aria-label={ouvindo ? 'Parar de ouvir' : 'Falar a pergunta'}
      title={ouvindo ? 'Parar de ouvir' : 'Falar a pergunta'}
      className={`flex w-11 shrink-0 items-center justify-center rounded-xl border disabled:opacity-50 ${
        ouvindo
          ? 'animate-pulse border-red-500 bg-red-50 text-red-600 dark:bg-red-950 dark:text-red-400'
          : 'border-zinc-300 text-zinc-500 hover:border-lobato hover:text-lobato dark:border-zinc-700 dark:text-zinc-400'
      }`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0" />
        <path d="M12 18v3" />
      </svg>
    </button>
  );
}
