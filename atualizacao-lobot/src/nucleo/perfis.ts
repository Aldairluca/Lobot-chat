/**
 * Perfis (config/perfis.yaml): que módulos, lojas e informações cada usuário enxerga.
 */
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { z } from 'zod';
import { caminhoDoProjeto } from './caminhos.js';

const esquemaPerfil = z.object({
  perfil: z.string().min(1),
  usuarios: z.array(z.string().min(1)).min(1),
  modulos: z.array(z.string().min(1)),
  lojas: z.array(z.number().int().positive()).min(1),
  ver_vendedores: z.boolean(),
  ver_desconto: z.boolean(),
  /** false = não vê custo, lucro nem margem (ferramentas que não sabem esconder ficam bloqueadas). */
  ver_margem: z.boolean().default(true),
  /** false = não vê faturamento nem valores vendidos/transferidos em R$ (ferramentas que não sabem esconder ficam bloqueadas). */
  ver_faturamento: z.boolean().default(true),
  /** Código do vendedor (IDVENDEDOR): o perfil só enxerga as PRÓPRIAS vendas e a própria carteira. */
  vendedor: z.number().int().positive().optional(),
  /** Ferramentas liberadas. Sem a lista = todas as do módulo (respeitadas as outras travas). */
  ferramentas: z.array(z.string().min(1)).min(1).optional(),
  /** Nome do especialista mostrado à IA (ex.: "Especialista de vendas"). */
  especialista: z.string().min(1).optional(),
  /** Instruções extras do especialista para a IA (como responder a esse público). */
  instrucoes: z.string().min(1).optional(),
});

export type DefinicaoPerfil = z.infer<typeof esquemaPerfil>;

export class AcessoNegado extends Error {
  constructor(motivo: string) {
    super(`Acesso negado: ${motivo}`);
    this.name = 'AcessoNegado';
  }
}

export interface Perfil extends DefinicaoPerfil {
  usuario: string;
}

export function carregarPerfis(arquivo = 'config/perfis.yaml'): DefinicaoPerfil[] {
  const dados = parse(readFileSync(caminhoDoProjeto(arquivo), 'utf8'));
  const perfis = z.array(esquemaPerfil).parse(dados);
  const vistos = new Set<string>();
  for (const p of perfis) {
    for (const u of p.usuarios) {
      const chave = u.toLowerCase();
      if (vistos.has(chave)) throw new Error(`Usuário ${u} aparece em mais de um perfil em ${arquivo}`);
      vistos.add(chave);
    }
    if (p.vendedor !== undefined && (p.ver_vendedores || p.ver_desconto)) {
      throw new Error(`Perfil ${p.perfil} em ${arquivo}: com "vendedor" definido, ver_vendedores e ver_desconto precisam ser false`);
    }
  }
  return perfis;
}

export function perfilDoUsuario(usuario: string | undefined, perfis = carregarPerfis()): Perfil {
  const nome = usuario?.trim();
  if (!nome) throw new AcessoNegado('usuário não informado (defina LOBOT_USUARIO no .env)');
  const def = perfis.find((p) => p.usuarios.some((u) => u.toLowerCase() === nome.toLowerCase()));
  if (!def) throw new AcessoNegado(`o usuário "${nome}" não está em nenhum perfil de config/perfis.yaml`);
  return { ...def, usuario: nome };
}

export function exigirModulo(perfil: Perfil, modulo: string): void {
  if (!perfil.modulos.includes(modulo)) {
    throw new AcessoNegado(`o perfil ${perfil.perfil} não tem acesso ao módulo ${modulo}`);
  }
}

/** Lojas pedidas, validadas contra o perfil. Sem pedido = todas as lojas do perfil. */
export function lojasPermitidas(perfil: Perfil, pedidas?: number[]): number[] {
  if (!pedidas?.length) return [...perfil.lojas].sort((a, b) => a - b);
  const fora = pedidas.filter((l) => !perfil.lojas.includes(l));
  if (fora.length) throw new AcessoNegado(`o perfil ${perfil.perfil} não enxerga a(s) loja(s) ${fora.join(', ')}`);
  return [...new Set(pedidas)].sort((a, b) => a - b);
}

export function exigirVerVendedores(perfil: Perfil): void {
  if (!perfil.ver_vendedores) throw new AcessoNegado(`o perfil ${perfil.perfil} não pode ver informações por vendedor`);
}

export function exigirVerDesconto(perfil: Perfil): void {
  if (!perfil.ver_desconto) throw new AcessoNegado(`o perfil ${perfil.perfil} não pode ver descontos`);
}

/**
 * Consulta livre não tem como filtrar loja, vendedor e desconto por dentro do SQL,
 * então só é liberada para perfis sem nenhuma restrição.
 */
export function temAcessoTotal(perfil: Perfil, todasAsLojas: number[]): boolean {
  const todas = todasAsLojas.every((l) => perfil.lojas.includes(l));
  return todas && perfil.ver_vendedores && perfil.ver_desconto && perfil.ver_margem && perfil.ver_faturamento && perfil.vendedor === undefined;
}

export function exigirAcessoTotal(perfil: Perfil, todasAsLojas: number[]): void {
  if (!temAcessoTotal(perfil, todasAsLojas)) {
    throw new AcessoNegado(`a consulta livre só é liberada para perfis sem restrição de loja, vendedor ou desconto`);
  }
}

/** O que a ferramenta declara saber fazer com os limites do perfil (ver Ferramenta em ferramentas.ts). */
export interface CapacidadesFerramenta {
  nome: string;
  escopoVendedor?: boolean;
  respeitaMargem?: boolean;
  respeitaFaturamento?: boolean;
}

/**
 * Por que o perfil não pode usar a ferramenta (null = pode). Quatro travas:
 * 1) lista de ferramentas do perfil; 2) perfil de vendedor só usa ferramenta que filtra pelo vendedor;
 * 3) perfil sem margem só usa ferramenta que não mostra (ou esconde) custo, lucro e margem;
 * 4) perfil sem faturamento só usa ferramenta que não mostra (ou esconde) valores vendidos em R$.
 */
export function motivoBloqueio(perfil: Perfil, f: CapacidadesFerramenta): string | null {
  if (perfil.ferramentas && !perfil.ferramentas.includes(f.nome)) {
    return `a ferramenta ${f.nome} não está liberada para o perfil ${perfil.perfil}`;
  }
  if (perfil.vendedor !== undefined && !f.escopoVendedor) {
    return `a ferramenta ${f.nome} não filtra por vendedor e não pode ser usada pelo perfil ${perfil.perfil}`;
  }
  if (!perfil.ver_margem && !f.respeitaMargem) {
    return `a ferramenta ${f.nome} mostra custo ou margem, que o perfil ${perfil.perfil} não pode ver`;
  }
  if (!perfil.ver_faturamento && !f.respeitaFaturamento) {
    return `a ferramenta ${f.nome} mostra faturamento ou valores vendidos, que o perfil ${perfil.perfil} não pode ver`;
  }
  return null;
}

export function exigirFerramenta(perfil: Perfil, f: CapacidadesFerramenta): void {
  const motivo = motivoBloqueio(perfil, f);
  if (motivo) throw new AcessoNegado(motivo);
}

/** Colunas de custo, lucro e margem, escondidas de perfis com ver_margem = false. */
export const CHAVES_CUSTO_MARGEM = new Set(['lucro_bruto', 'lucratividade_bruta', 'lucro', 'margem', 'lucro_devolvido']);
