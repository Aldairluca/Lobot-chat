/**
 * Tour guiado do primeiro acesso: versão e passos. Para mudar textos ou a ordem, mexa só aqui.
 *
 * TOUR_VERSAO: suba para 2, 3… quando lançar algo novo que mereça o tour de novo; todo mundo que viu uma versão
 * menor vê outra vez no próximo acesso.
 *
 * Cada passo aponta para um elemento marcado com data-tour="…" na tela (seletor). Se o elemento não estiver visível,
 * tenta o seletorCelular (com o textoCelular); se nenhum estiver, o passo é pulado e o contador se ajusta.
 * seletor null = balão no centro da tela, sem apontar para nada.
 * posicao: lado preferido do balão em relação ao elemento; se não couber, vai para o lado que couber.
 */
export const TOUR_VERSAO = 1;

export type PosicaoTour = 'abaixo' | 'acima' | 'direita';

export interface PassoTour {
  id: string;
  seletor: string | null;
  posicao?: PosicaoTour;
  seletorCelular?: string;
  posicaoCelular?: PosicaoTour;
  titulo: string;
  texto: string;
  textoCelular?: string;
  /** Texto do botão de avançar neste passo (padrão: Próximo; no último, Começar). */
  botao?: string;
}

export const PASSOS_TOUR: PassoTour[] = [
  {
    id: 'pergunta',
    seletor: '[data-tour="pergunta"]',
    posicao: 'acima',
    titulo: 'Pergunte do seu jeito 💬',
    texto: 'Escreva aqui como se estivesse falando com alguém. Se não souber por onde começar, clique em um dos cards de sugestão acima.',
  },
  {
    id: 'relatorio',
    seletor: '[data-tour="relatorio"]',
    posicao: 'abaixo',
    titulo: 'Transforme a conversa em relatório 📊',
    texto: 'Depois de levantar as informações que precisa, clique aqui. O Lobot junta tudo num relatório organizado, pronto pra usar ou repassar.',
  },
  {
    id: 'historico',
    seletor: '[data-tour="historico"]',
    posicao: 'direita',
    seletorCelular: '[data-tour="menu"]',
    posicaoCelular: 'abaixo',
    titulo: 'Suas conversas ficam salvas 🕘',
    texto: 'Aqui você encontra as conversas anteriores e pode continuar de onde parou.',
    textoCelular: 'Toque aqui pra ver suas conversas anteriores.',
  },
  {
    id: 'dica',
    seletor: null,
    titulo: 'Uma última dica 💡',
    texto: 'Embaixo de cada resposta aparecem sugestões de próxima pergunta. Clique nelas pra ver os dados por loja, comparar períodos e muito mais.',
    botao: 'Começar',
  },
];
