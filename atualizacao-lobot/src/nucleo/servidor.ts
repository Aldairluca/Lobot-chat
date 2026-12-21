/**
 * Monta o servidor MCP de um módulo. Não sabe qual transporte será usado.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Exportador } from './exportar.js';
import {
  executarFerramenta, formatarResultado, mensagemDeErro, type Ambiente, type Ferramenta,
} from './ferramentas.js';
import { motivoBloqueio, temAcessoTotal } from './perfis.js';

/** Ferramentas do módulo que o perfil pode usar (as outras nem são registradas: a IA não as vê). */
function ferramentasDoPerfil(amb: Ambiente): Ferramenta[] {
  const total = temAcessoTotal(amb.perfil, amb.dicionario.todasAsEmpresas());
  return amb.modulo.ferramentas.filter((f) => motivoBloqueio(amb.perfil, f) === null && (!f.acessoTotal || total));
}

function textoEspecialista(amb: Ambiente): string[] {
  const p = amb.perfil;
  const linhas: string[] = [];
  if (p.especialista) linhas.push(`Você atende como: ${p.especialista}.`);
  if (p.instrucoes) linhas.push(p.instrucoes.trim());
  if (p.vendedor !== undefined) {
    linhas.push(`Este usuário é o vendedor de código ${p.vendedor}: as vendas e os clientes já vêm filtrados para ele. `
      + 'Ele não pode ver números de outros vendedores, rankings da equipe nem descontos; se pedir, explique que não tem acesso.');
  }
  if (!p.ver_margem) linhas.push('Este perfil não vê custo, lucro nem margem. Se pedir, explique que não tem acesso.');
  if (!p.ver_faturamento) {
    linhas.push('Este perfil não vê faturamento, valores vendidos em R$ nem participação nas vendas da loja: responda só com '
      + 'quantidades (número de vendas, peças, pedidos, entregas, estoque) e prazos. Se pedir valores de venda, explique que não tem acesso. '
      + 'Se faturamento_margem estiver entre as ferramentas, ela traz o NÚMERO de vendas (sem R$); com agrupar_por = produto traz o ranking dos '
      + 'produtos mais vendidos em quantidade de peças (use para "meus produtos mais vendidos").');
  }
  return linhas;
}

const VERSAO = '0.1.0';

function instrucoes(amb: Ambiente): string {
  return [
    `${amb.modulo.titulo}: acesso somente leitura ao ERP CISS (IBM DB2) da Lobato Casa e Construção. ${amb.modulo.descricao}`,
    '',
    'Como usar:',
    '- Prefira as ferramentas fixas: os números delas batem com as telas do CISS. Use consulta_livre só quando nenhuma responde.',
    '- Sempre informe as datas do período. Nunca assuma o mês corrente; se o usuário não disser o período, pergunte.',
    '- Valores em R$, percentuais já calculados. Ao somar lojas ou grupos, some valores e recalcule os %, nunca faça média de %.',
    '- Resultados grandes são cortados no limite de linhas; para o completo, use exportar (gera .xlsx).',
    `- Usuário atual: ${amb.perfil.usuario} (perfil ${amb.perfil.perfil}; lojas ${amb.perfil.lojas.join(', ')}).`,
    ...textoEspecialista(amb).map((l) => `- ${l}`),
    '',
    amb.dicionario.resumo(false),
  ].join('\n');
}

const ANOTACOES = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

export function criarServidor(amb: Ambiente, exportador: Exportador): McpServer {
  const servidor = new McpServer(
    { name: `lobot-${amb.modulo.nome}`, title: amb.modulo.titulo, version: VERSAO },
    { instructions: instrucoes(amb) },
  );

  servidor.registerResource(
    'dicionario',
    `lobot://${amb.modulo.nome}/dicionario`,
    { title: `Dicionário — ${amb.modulo.titulo}`, description: 'Regras de negócio, tabelas e colunas do CISS usadas pelo módulo.', mimeType: 'text/markdown' },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: amb.dicionario.resumo(true) }] }),
  );

  const liberadas = ferramentasDoPerfil(amb);
  for (const f of liberadas) {
    servidor.registerTool(
      f.nome,
      { title: f.titulo, description: f.descricao, inputSchema: f.parametros, annotations: { ...ANOTACOES, title: f.titulo } },
      async (args: unknown) => {
        try {
          const { resultado, fonte } = await executarFerramenta(f, args, amb);
          // A fonte vai fora do texto (_meta): o chat mostra a linha de fonte; a IA continua vendo só o texto.
          return {
            content: [{ type: 'text' as const, text: formatarResultado(resultado, amb.conexao.limites.maxLinhas) }],
            _meta: { 'lobot/fonte': fonte },
          };
        } catch (e) {
          return { isError: true, content: [{ type: 'text' as const, text: mensagemDeErro(e, amb.dicionario) }] };
        }
      },
    );
  }

  const exportaveis = liberadas.filter((f) => f.exportavel);
  const podeExportar = !amb.perfil.ferramentas || amb.perfil.ferramentas.includes('exportar');
  if (exportaveis.length && podeExportar) registrarExportar(servidor, amb, exportaveis, exportador);
  return servidor;
}

function registrarExportar(servidor: McpServer, amb: Ambiente, exportaveis: Ferramenta[], exportador: Exportador): void {
  const nomes = exportaveis.map((f) => f.nome) as [string, ...string[]];
  servidor.registerTool(
    'exportar',
    {
      title: 'Exportar para Excel (.xlsx)',
      description:
        'Gera uma planilha .xlsx com o resultado COMPLETO de outra ferramenta (sem o corte de linhas da conversa) e devolve '
        + `onde o arquivo ficou. Informe a ferramenta e os mesmos parâmetros usados nela. Ferramentas exportáveis: ${nomes.join(', ')}. `
        + `Teto da exportação: ${amb.conexao.limites.maxLinhasExportacao} linhas por consulta.`,
      inputSchema: {
        ferramenta: z.enum(nomes).describe('Nome da ferramenta cujo resultado será exportado.'),
        parametros: z.record(z.string(), z.unknown()).default({}).describe('Os mesmos parâmetros usados na ferramenta.'),
        nome_arquivo: z.string().trim().max(80).optional().describe('Nome base do arquivo (sem extensão).'),
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false, title: 'Exportar para Excel' },
    },
    async ({ ferramenta, parametros, nome_arquivo }) => {
      try {
        const alvo = exportaveis.find((f) => f.nome === ferramenta)!;
        const { resultado } = await executarFerramenta(alvo, parametros, amb, { exportacao: true, nomeNoLog: `exportar:${alvo.nome}` });
        const notas = [
          resultado.titulo,
          `Gerado pelo Lobot em ${new Date().toLocaleString('pt-BR')} para ${amb.perfil.usuario}.`,
          `Parâmetros: ${JSON.stringify(parametros)}`,
          ...(resultado.notas ?? []),
        ];
        const arquivo = await exportador.exportar(nome_arquivo || `${amb.modulo.nome}-${alvo.nome}`, resultado.tabelas, notas);
        const cortadas = resultado.tabelas.filter((t) => t.cortado).map((t) => t.nome);
        const texto = [
          `Planilha gerada com ${arquivo.linhas} linha(s) em ${resultado.tabelas.length} aba(s).`,
          arquivo.caminho ? `Arquivo: ${arquivo.caminho}` : `Download: ${arquivo.url}`,
          cortadas.length ? `⚠️ Mesmo na exportação, ${cortadas.join(', ')} chegou ao teto de ${amb.conexao.limites.maxLinhasExportacao} linhas. Reduza o período ou filtre.` : '',
        ].filter(Boolean).join('\n');
        return { content: [{ type: 'text' as const, text: texto }] };
      } catch (e) {
        return { isError: true, content: [{ type: 'text' as const, text: mensagemDeErro(e, amb.dicionario) }] };
      }
    },
  );
}
