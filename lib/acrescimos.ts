/**
 * Acréscimos enquanto o Lobot pensa: a pessoa escreve mais uma informação durante a análise e ela entra na análise
 * em andamento, na próxima rodada de consultas (ou antes da resposta final). Fica só na memória do processo do chat
 * (um pedido dura segundos); cada pedido é da pessoa que o abriu, e só ela acrescenta nele ou o para.
 */
import 'server-only';

export const MAX_ACRESCIMOS = 3;
export const MAX_ACRESCIMO = 1000;
const VALIDADE_MS = 10 * 60 * 1000;

interface Pedido {
  usuario: string;
  pendentes: string[];
  usados: string[];
  criado: number;
  /** A pessoa clicou em Parar: a análise para e nada é salvo. */
  parado: boolean;
  controle: AbortController;
}

const g = globalThis as unknown as { __lobotAcrescimos?: Map<string, Pedido> };
const pedidos = (g.__lobotAcrescimos ??= new Map());

export const idValido = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9-]{8,64}$/.test(id);

function faxina() {
  const agora = Date.now();
  for (const [id, p] of pedidos) if (agora - p.criado > VALIDADE_MS) pedidos.delete(id);
}

export function abrirPedido(id: string, usuario: string): void {
  faxina();
  pedidos.set(id, { usuario: usuario.toLowerCase(), pendentes: [], usados: [], criado: Date.now(), parado: false, controle: new AbortController() });
}

/** Para a análise em andamento. false = o pedido já terminou (ou não é desta pessoa). */
export function pararPedido(id: string, usuario: string): boolean {
  const p = pedidos.get(id);
  if (!p || p.usuario !== usuario.toLowerCase()) return false;
  p.parado = true;
  p.controle.abort();
  return true;
}

export const foiParado = (id: string | undefined): boolean => !!id && !!pedidos.get(id)?.parado;

/** Sinal que cancela a chamada à IA quando a pessoa para. */
export const sinalDo = (id: string | undefined): AbortSignal | undefined => (id ? pedidos.get(id)?.controle.signal : undefined);

/** ok = vai entrar na análise; fechado = a resposta já terminou (ou o pedido não é desta pessoa). */
export function acrescentar(id: string, usuario: string, texto: string): 'ok' | 'fechado' | 'limite' {
  const p = pedidos.get(id);
  if (!p || p.usuario !== usuario.toLowerCase()) return 'fechado';
  if (p.pendentes.length + p.usados.length >= MAX_ACRESCIMOS) return 'limite';
  p.pendentes.push(texto.replace(/\s+/g, ' ').trim().slice(0, MAX_ACRESCIMO));
  return 'ok';
}

/** Tira os que chegaram (para entrar na análise agora) e marca como usados. */
export function retirar(id: string | undefined): string[] {
  const p = id ? pedidos.get(id) : undefined;
  if (!p || !p.pendentes.length) return [];
  const novos = p.pendentes.splice(0);
  p.usados.push(...novos);
  return novos;
}

export function temPendentes(id: string | undefined): boolean {
  return !!id && !!pedidos.get(id)?.pendentes.length;
}

/** Fecha o pedido: devolve os que entraram na análise e os que chegaram tarde demais. */
export function fecharPedido(id: string): { usados: string[]; naoUsados: string[]; parado: boolean } {
  const p = pedidos.get(id);
  pedidos.delete(id);
  return { usados: p?.usados ?? [], naoUsados: p?.pendentes ?? [], parado: !!p?.parado };
}

/** Texto que vai para a IA junto com os acréscimos. */
export function textoAcrescimos(notas: string[], final: boolean): string {
  const lista = notas.map((n) => `- ${n}`).join('\n');
  return final
    ? `Enquanto você respondia, o usuário acrescentou:\n${lista}\nRefaça a resposta final levando isso em conta (consulte de novo se precisar).`
    : `O usuário acrescentou enquanto você trabalhava (leve em conta daqui em diante):\n${lista}`;
}
