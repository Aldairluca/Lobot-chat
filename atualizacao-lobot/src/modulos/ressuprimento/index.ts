/**
 * Módulo Ressuprimento — transferências entre as lojas (nunca compra a fornecedor).
 * Regras em docs/spec-ressuprimento.md; descoberta em docs/descoberta-ressuprimento.md.
 * Credencial: a do módulo ressuprimento no .env do Lobot (usuário sem DBADM/DATAACCESS/ACCESSCTRL/SECADM).
 */
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { DefinicaoModulo } from '../../nucleo/ferramentas.js';
import { consultaLivre, descreverTabela } from '../../nucleo/ferramentas-apoio.js';
import { pedidosCompraAbertos } from './ferramentas/pedidos-compra-abertos.js';
import { pedidosTransferenciaAbertos } from './ferramentas/pedidos-transferencia-abertos.js';
import { situacaoItem } from './ferramentas/situacao-item.js';
import { sugestaoTransferencia } from './ferramentas/sugestao-transferencia.js';

export const modulo: DefinicaoModulo = {
  nome: 'ressuprimento',
  titulo: 'Lobot · Ressuprimento',
  descricao:
    'Transferências entre as lojas (Matriz, Manoa, CD, Terra Nova): o que transferir, de onde e quanto, situação de itens '
    + 'e pedidos de transferência em aberto; também lista os pedidos de compra a fornecedor em aberto (parcialmente '
    + 'atendidos, sem recebimento, atrasados), só como consulta. Só distribuição entre lojas — nunca sugerir compra a fornecedor. O Claude é o '
    + 'analista e a decisão é de quem transfere: sempre mostre os avisos de cada linha e as listas à parte (nada é descartado '
    + 'sem aviso).',
  pasta: dirname(fileURLToPath(import.meta.url)),
  ferramentas: [sugestaoTransferencia, situacaoItem, pedidosTransferenciaAbertos, pedidosCompraAbertos, descreverTabela, consultaLivre],
};
