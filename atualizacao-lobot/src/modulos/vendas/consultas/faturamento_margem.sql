-- faturamento_margem: somas de venda e devolução por dimensão, com linha de total.
-- Regra validada contra a tela "Análise Gerencial de Venda > Vendas por Empresa"
-- (23/10/2026 até 09:11 e 19/10/2026 dia inteiro): ver docs/descoberta-vendas.md.
--   venda     = OPERACAO_INTERNA.TIPOMOVIMENTO 'V'; devolução = 'E' (entra negativa na líquida)
--   lucro     = VALLUCRO (unitário, custo gerencial gravado na venda) × QTDPRODUTO
--   exclusões = nota cancelada, operação 1301 (NF de origem cupom), componentes de kit,
--               devolução marcada como gerar reentrega (DEVOLUCAO_LOGISTICA_MOVIMENTO)
--               (validado jan a out/2026, mês a mês, nas 4 lojas, no centavo)
-- Trechos: {{EMPRESA}} (E.IDEMPRESA ou 0), {{DIMENSAO}}, {{JUNCAO}}, {{NOME}}, {{EMPRESAS}}, {{FILTRO}}, {{ORDEM}}
-- Parâmetros: data inicial, data final, empresas..., filtro...
WITH ITENS AS (
  SELECT {{EMPRESA}} AS EMP,
         {{DIMENSAO}} AS DIM,
         O.TIPOMOVIMENTO AS TM,
         BIGINT(E.IDEMPRESA) * 1000000000 + E.IDPLANILHA AS DOC,
         E.VALTOTLIQUIDO AS VALOR,
         E.VALLUCRO * E.QTDPRODUTO AS LUCRO,
         E.QTDPRODUTO AS QTD
    FROM DBA.ESTOQUE_ANALITICO E
    JOIN DBA.NOTAS N            ON N.IDEMPRESA = E.IDEMPRESA AND N.IDPLANILHA = E.IDPLANILHA
    JOIN DBA.OPERACAO_INTERNA O ON O.IDOPERACAO = E.IDOPERACAO
    {{JUNCAO}}
   WHERE E.DTMOVIMENTO BETWEEN ? AND ?
     AND E.IDEMPRESA IN ({{EMPRESAS}})
     {{FILTRO}}
     AND N.FLAGNOTACANCEL = 'F'
     AND O.FLAGMOVPRODUTOS = 'T'
     AND O.TIPOMOVIMENTO IN ('V', 'E')
     AND E.IDOPERACAO <> 1301
     -- Devolução marcada como "gerar reentrega" na logística não é devolução de venda (mesmo critério da
     -- view VW_GEA_DEVOLUCOES_DIARIAS do CISS); cobre refaturamento e reentrega
     AND NOT (O.TIPOMOVIMENTO = 'E' AND EXISTS (
           SELECT 1
             FROM DBA.DEVOLUCAO_LOGISTICA_MOVIMENTO DLM
            WHERE DLM.IDEMPRESA = E.IDEMPRESA
              AND DLM.IDPLANILHA = E.IDPLANILHA
              AND DLM.NUMSEQUENCIADEV = E.NUMSEQUENCIA
              AND DLM.IDSUBPRODUTO = E.IDSUBPRODUTO
              AND DLM.FLAGGERARREENTREGA = 'T'))
     AND COALESCE(E.NUMSEQUENCIAKIT, 0) <= 0
), A AS (
  SELECT EMP, DIM, GROUPING(DIM) AS TOTAL,
         SUM(CASE WHEN TM = 'V' THEN VALOR ELSE 0 END) AS VENDA_BRUTA,
         SUM(CASE WHEN TM = 'E' THEN VALOR ELSE 0 END) AS DEVOLUCOES,
         SUM(CASE WHEN TM = 'V' THEN LUCRO ELSE 0 END) AS LUCRO_BRUTO,
         SUM(CASE WHEN TM = 'E' THEN LUCRO ELSE 0 END) AS LUCRO_DEVOLVIDO,
         SUM(CASE WHEN TM = 'V' THEN QTD ELSE -QTD END) AS QTD_LIQUIDA,
         COUNT(DISTINCT CASE WHEN TM = 'V' THEN DOC END) AS VENDAS
    FROM ITENS
   GROUP BY GROUPING SETS ((EMP, DIM), ())
)
SELECT A.TOTAL, A.EMP, A.DIM, {{NOME}} AS NOME,
       A.VENDA_BRUTA, A.DEVOLUCOES, A.LUCRO_BRUTO, A.LUCRO_DEVOLVIDO, A.QTD_LIQUIDA, A.VENDAS
  FROM A
 ORDER BY A.TOTAL DESC, {{ORDEM}}
