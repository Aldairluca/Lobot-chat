'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { BotaoTema } from '../tema';
import { BotaoVoltar } from '../voltar';

interface Usuario {
  email: string;
  perfil: string | null;
  temConta: boolean;
  ultimoAcesso: string | null;
  euMesmo: boolean;
}

interface Perfil {
  perfil: string;
  especialista: string | null;
}

const campo =
  'rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-lobato dark:border-zinc-700 dark:bg-zinc-950';
const botaoLeve = 'rounded-md px-2 py-1 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800';

/** Senha provisória sem letras que se confundem (l, I, O, 0). */
function gerarSenha(): string {
  const letras = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const n = crypto.getRandomValues(new Uint32Array(10));
  return Array.from(n, (x) => letras[x % letras.length]).join('');
}

function quando(iso: string | null): string {
  if (!iso) return 'nunca';
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Manaus', dateStyle: 'short', timeStyle: 'short' });
}

const rotulo = (p: Perfil) => (p.especialista ? `${p.perfil} · ${p.especialista}` : p.perfil);

/** Opção que cria um perfil individual para o vendedor (precisa do código dele no CISS). */
const VENDEDOR = 'vendedor';
const ROTULO_VENDEDOR = 'Vendedor · Assistente de vendas (sem margem)';

/** Rótulo do perfil atual de alguém, inclusive os individuais de vendedor (vendedor-13279). */
function rotuloAtual(nome: string, perfis: Perfil[]): string {
  const v = nome.match(/^vendedor-(\d+)$/);
  if (v) return `Vendedor ${v[1]} · Assistente de vendas`;
  const p = perfis.find((x) => x.perfil === nome);
  return p ? rotulo(p) : nome;
}

export default function Admin() {
  const router = useRouter();
  const [usuarios, setUsuarios] = useState<Usuario[]>([]);
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [semAcesso, setSemAcesso] = useState('');
  const [aviso, setAviso] = useState<{ texto: string; erro: boolean } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const [perfil, setPerfil] = useState('');
  const [codigo, setCodigo] = useState('');

  const carregar = useCallback(async () => {
    const r = await fetch('/api/admin/usuarios');
    if (r.status === 401) return router.replace('/login');
    const d = await r.json();
    if (r.status === 403) setSemAcesso(d.erro);
    else if (!r.ok) setAviso({ texto: d.erro, erro: true });
    else {
      setUsuarios(d.usuarios);
      setPerfis(d.perfis);
    }
    setCarregando(false);
  }, [router]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function pedir(metodo: 'POST' | 'PATCH' | 'DELETE', corpo: object, sucesso: string, url = '/api/admin/usuarios'): Promise<boolean> {
    setOcupado(true);
    setAviso(null);
    try {
      const r = await fetch(url, {
        method: metodo,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(corpo),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        setAviso({ texto: d.erro ?? 'Não deu certo. Tente de novo.', erro: true });
        return false;
      }
      setAviso({ texto: sucesso, erro: false });
      await carregar();
      return true;
    } catch {
      setAviso({ texto: 'Não consegui falar com o servidor. Tente de novo.', erro: true });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    const ok = await pedir(
      'POST',
      { email, senha, perfil, vendedor: perfil === VENDEDOR ? codigo : undefined },
      `Acesso criado para ${email.trim().toLowerCase()}. Passe a senha para a pessoa: ${senha}`,
    );
    if (ok) {
      setEmail('');
      setSenha('');
      setCodigo('');
    }
  }

  function mudarPerfil(u: Usuario, novo: string) {
    if (!novo || novo === u.perfil) return;
    if (novo === VENDEDOR) {
      const c = prompt(`Código do vendedor de ${u.email} no CISS:`);
      if (!c?.trim()) return;
      pedir('PATCH', { email: u.email, perfil: VENDEDOR, vendedor: c.trim() }, `${u.email} agora é o vendedor ${c.trim()}.`);
      return;
    }
    if (!confirm(`Mudar ${u.email} para o perfil "${novo}"? Vale a partir da próxima pergunta dela.`)) return;
    pedir('PATCH', { email: u.email, perfil: novo }, `${u.email} agora está no perfil ${novo}.`);
  }

  function novaSenha(u: Usuario) {
    const s = prompt(`Nova senha para ${u.email} (mínimo 8 caracteres):`, gerarSenha());
    if (s === null) return;
    pedir('PATCH', { email: u.email, senha: s }, `Senha de ${u.email} trocada. Passe para a pessoa: ${s}`);
  }

  function resetarTour(u: Usuario) {
    if (!confirm(`Resetar o tour de ${u.email}? O tour guiado aparece de novo no próximo acesso.`)) return;
    pedir('DELETE', { email: u.email }, `Tour de ${u.email} resetado: aparece de novo no próximo acesso.`, '/api/admin/tour');
  }

  function remover(u: Usuario) {
    if (!confirm(`Remover o acesso de ${u.email}? A conta é apagada, o e-mail sai do perfil e as conversas salvas são apagadas.`)) return;
    pedir('DELETE', { email: u.email }, `Acesso de ${u.email} removido.`);
  }

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-zinc-200 bg-white px-5 py-3 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex min-w-0 items-center gap-2">
          <BotaoVoltar href="/" para="o chat" />
          <div className="font-semibold">
            Lobot <span className="text-lobato">·</span> Usuários
          </div>
        </div>
        <div className="flex items-center gap-3 text-sm text-zinc-500 dark:text-zinc-400">
          <Link href="/admin/especialistas" className="rounded-md px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-800">
            Especialistas
          </Link>
          <BotaoTema />
        </div>
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-5xl px-4 py-6">
          {carregando ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">Carregando…</p>
          ) : semAcesso ? (
            <p className="text-sm text-zinc-500 dark:text-zinc-400">{semAcesso}</p>
          ) : (
            <>
              <section className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-900">
                <h2 className="font-semibold">Novo acesso</h2>
                <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                  Cria o login e coloca o e-mail no perfil do Lobot. Gestor vê só a loja dele; logística e vendedor não veem
                  margem; compras não vê vendedores nem descontos; vendedor vê só as próprias vendas e clientes.
                </p>
                <form onSubmit={criar} className="mt-4 grid gap-3 sm:grid-cols-[1.4fr_1fr_1.4fr_auto]">
                  <input
                    type="email"
                    required
                    placeholder="e-mail"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={campo}
                  />
                  <div className="flex gap-1">
                    <input
                      type="text"
                      required
                      minLength={8}
                      placeholder="senha"
                      value={senha}
                      onChange={(e) => setSenha(e.target.value)}
                      className={`${campo} min-w-0 flex-1`}
                    />
                    <button type="button" onClick={() => setSenha(gerarSenha())} className={botaoLeve} title="Gerar uma senha">
                      Gerar
                    </button>
                  </div>
                  <select required value={perfil} onChange={(e) => setPerfil(e.target.value)} className={campo}>
                    <option value="">perfil…</option>
                    {perfis.map((p) => (
                      <option key={p.perfil} value={p.perfil}>
                        {rotulo(p)}
                      </option>
                    ))}
                    <option value={VENDEDOR}>{ROTULO_VENDEDOR}</option>
                  </select>
                  <button
                    type="submit"
                    disabled={ocupado}
                    className="rounded-lg bg-lobato px-4 py-2 text-sm font-medium text-white hover:bg-lobato-escuro disabled:opacity-50"
                  >
                    Criar
                  </button>
                  {perfil === VENDEDOR && (
                    <div className="sm:col-span-4">
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]+"
                        required
                        placeholder="código do vendedor no CISS (ex.: 13279)"
                        value={codigo}
                        onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))}
                        className={`${campo} w-full sm:w-80`}
                      />
                      <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                        Confira o código: o vendedor vai ver as vendas e os clientes desse código.
                      </p>
                    </div>
                  )}
                </form>
              </section>

              {aviso && (
                <p
                  className={`mt-4 rounded-lg px-4 py-2 text-sm ${
                    aviso.erro
                      ? 'bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-300'
                      : 'bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-300'
                  }`}
                >
                  {aviso.texto}
                </p>
              )}

              <section className="mt-6 overflow-x-auto rounded-2xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
                <table className="w-full text-sm">
                  <thead className="bg-zinc-50 text-left dark:bg-zinc-800/50">
                    <tr>
                      <th className="px-4 py-2 font-semibold">E-mail</th>
                      <th className="px-4 py-2 font-semibold">Perfil</th>
                      <th className="px-4 py-2 font-semibold">Último acesso</th>
                      <th className="px-4 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {usuarios.map((u) => (
                      <tr key={u.email} className="border-t border-zinc-100 dark:border-zinc-800">
                        <td className="px-4 py-2">
                          {u.email}
                          {u.euMesmo && <span className="ml-2 text-xs text-zinc-400">(você)</span>}
                          {!u.temConta && (
                            <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                              sem login
                            </span>
                          )}
                          {!u.perfil && (
                            <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700 dark:bg-red-950 dark:text-red-300">
                              sem perfil
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2">
                          <select
                            value={u.perfil ?? ''}
                            disabled={ocupado || u.euMesmo}
                            onChange={(e) => mudarPerfil(u, e.target.value)}
                            className={`${campo} py-1`}
                          >
                            {!u.perfil && <option value="">escolha…</option>}
                            {u.perfil && !perfis.some((p) => p.perfil === u.perfil) && <option value={u.perfil}>{rotuloAtual(u.perfil, perfis)}</option>}
                            {perfis.map((p) => (
                              <option key={p.perfil} value={p.perfil}>
                                {rotulo(p)}
                              </option>
                            ))}
                            <option value={VENDEDOR}>{ROTULO_VENDEDOR}…</option>
                          </select>
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-zinc-500 dark:text-zinc-400">
                          {u.temConta ? quando(u.ultimoAcesso) : '—'}
                        </td>
                        <td className="whitespace-nowrap px-4 py-2 text-right">
                          {u.temConta && (
                            <Link href={`/admin/conversas?usuario=${encodeURIComponent(u.email)}`} className={botaoLeve}>
                              Conversas
                            </Link>
                          )}
                          {u.temConta && (
                            <button disabled={ocupado} onClick={() => resetarTour(u)} className={botaoLeve} title="O tour guiado aparece de novo no próximo acesso">
                              Resetar tour
                            </button>
                          )}
                          <button disabled={ocupado} onClick={() => novaSenha(u)} className={botaoLeve}>
                            {u.temConta ? 'Nova senha' : 'Criar login'}
                          </button>
                          {!u.euMesmo && (
                            <button
                              disabled={ocupado}
                              onClick={() => remover(u)}
                              className={`${botaoLeve} text-red-600 dark:text-red-400`}
                            >
                              Remover
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
