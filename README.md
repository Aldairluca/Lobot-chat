# Lobot Chat

Site interno da Lobato para perguntar ao CISS em português, **sem precisar do Claude desktop**.
Login por e-mail e senha (Supabase); a IA é o Claude via API; os dados vêm do **Lobot**, com todas as travas dele
(só leitura, tabelas e colunas liberadas, sem CPF/telefone, limites e log de cada consulta).

```
Navegador ──login──► lobot-chat (Next.js, porta 3065, SRV-POWER-BI)
                        │  pergunta + ferramentas
                        ├──────────────► Claude (API da Anthropic)
                        │  ferramenta pedida pelo Claude
                        └──────────────► Lobot (processo filho, COM O USUÁRIO LOGADO) ──► CISS (DB2, só leitura)
```

- Cada pessoa abre o Lobot **com o próprio e-mail** (`LOBOT_USUARIO`), então valem o perfil, as lojas e as permissões
  dela em `config/perfis.yaml` do Lobot. E-mail fora dos perfis = sem acesso.
- O log do Lobot (`lobot-log.sqlite`) registra cada consulta com o e-mail de quem perguntou.
- As chaves do site (Claude, Supabase) **não** são repassadas ao Lobot.
- Sem exportar para Excel. As conversas ficam salvas no próprio servidor (ver "Conversas salvas").

## Instalação no SRV-POWER-BI

### 1. Supabase (login)
1. Em supabase.com, crie um projeto chamado `lobot-chat`.
2. **Authentication → Sign In / Providers**: deixe **Email** ligado e **desligue "Allow new users to sign up"**
   (só entra quem você cadastrar).
3. **Authentication → Users → Add user**: crie o seu usuário e o de cada gestor (e-mail + senha, marque "Auto confirm").
4. **Project Settings → API**: copie a **Project URL** e a chave **anon / publishable**.

### 2. Chave do Claude (API)
1. Em console.anthropic.com, com a conta da empresa, cadastre a forma de pagamento.
2. **API Keys → Create Key**, nome `lobot-chat`. Copie a chave (ela só aparece uma vez).
3. Em **Limits**, defina um **limite mensal de gasto**.
   A API é cobrada por uso e é separada do plano Team do Claude.

### 3. Lobot no servidor
O chat usa uma cópia do Lobot instalada no próprio servidor.
1. Copie a pasta do Lobot do seu PC para `C:\apps\lobot` (sem `node_modules`, `exportacoes`, `scripts\descoberta\saida`
   e `lobot-log.sqlite*`).
2. Copie também o `.env` do Lobot (credenciais do DB2). A linha `LOBOT_USUARIO` pode ficar: o chat a substitui.
3. No PowerShell do servidor:
   ```
   cd C:\apps\lobot
   npm install
   npm run build
   ```
4. Em `C:\apps\lobot\config\perfis.yaml`, inclua os **e-mails** de quem vai usar (os mesmos do Supabase). Exemplo:
   ```yaml
   - perfil: admin
     usuarios: [aldair, seu-email@lojalobato.com.br]
     modulos: [vendas, financeiro, ressuprimento, contabil, fiscal]
     lojas: [1, 2, 3, 4]
     ver_vendedores: true
     ver_desconto: true

   - perfil: gestao
     usuarios: [email-do-gestor@lojalobato.com.br]
     modulos: [vendas, financeiro]
     lojas: [1, 2, 3, 4]
     ver_vendedores: true
     ver_desconto: true
   ```
   Um e-mail só pode aparecer em um perfil.

> ⚠️ O README do Lobot pede usuários DB2 próprios (`lobot_vendas`, `lobot_financeiro`) antes de liberar para outras
> pessoas. Enquanto o DBA não cria, o chat usa o mesmo usuário do Lobot do seu PC. Mantenha a v1 restrita a você e à gestão.

### 4. O chat
1. Baixe o código do GitHub (pede login do GitHub se o repositório for privado):
   ```
   git clone https://github.com/Aldairluca/Lobot-chat.git C:\apps\lobot-chat
   ```
2. Copie `.env.example` para `.env.local` e preencha: Supabase (URL, chave anon e `SUPABASE_SERVICE_ROLE_KEY`),
   chave do Claude, `LOBOT_DIR=C:\apps\lobot` e `LOBOT_MODULOS=vendas,financeiro,ressuprimento`.
   **Não use `#` nos valores.** O `.env.local` nunca vai para o git.
3. No PowerShell do servidor:
   ```
   cd C:\apps\lobot-chat
   npm install
   npm run build
   pm2 start ecosystem.config.cjs
   pm2 save
   ```
4. Libere a porta no firewall do Windows (só rede interna):
   ```
   New-NetFirewallRule -DisplayName "Lobot Chat 3065" -Direction Inbound -Protocol TCP -LocalPort 3065 -Action Allow -Profile Domain,Private
   ```
5. Acesse de um computador da rede: `http://172.29.0.150:3065` (ou pelo Tailscale).

## Usuários (tela de admin)
Quem está no perfil `admin` do `perfis.yaml` vê o link **Usuários** no topo do chat (`/admin`). Lá dá para:
- **criar acesso**: e-mail, senha e perfil. Cria a conta no Supabase e coloca o e-mail no perfil do Lobot;
- **mudar o perfil** de alguém (vale na próxima pergunta, a sessão do Lobot dela é reaberta);
- **trocar a senha** (ou criar o login de um e-mail que só estava no `perfis.yaml`);
- **remover o acesso** (apaga a conta e tira o e-mail do perfil).

Precisa da `SUPABASE_SERVICE_ROLE_KEY` no `.env.local` (Supabase → Project Settings → API → service_role).

Perfis que a tela oferece (modelos em `lib/perfis.ts`, copiados dos MODELOS comentados no `perfis.yaml`):
| Perfil | Vê |
| --- | --- |
| `gestor-matriz`, `gestor-manoa`, `gestor-cd`, `gestor-terra-nova` | gerente de loja: só estoque, preço, transferências e entregas da loja dele. **Não** vê faturamento, margem, totais de venda, ranking/descontos da equipe nem clientes |
| `logistica` | entregas, transferências, estoque; sem margem, desconto nem vendedores |
| `financeiro` | módulo financeiro (contas a receber e a pagar, cartões, conciliação), todas as lojas |
| `compras` | giro, ruptura, itens parados, pedidos, margem por produto; sem vendedores nem descontos |
| `vendedor-<código>` | um perfil por vendedor (a tela pede o código do CISS): só as próprias vendas e clientes, sem margem |
| perfis feitos à mão (ex.: `admin`) | o que estiver no `perfis.yaml` |

O perfil de modelo é **criado** no `perfis.yaml` (a partir do modelo) quando entra a primeira pessoa. Depois disso, o
que vale é o que está no `perfis.yaml`: o modelo não é reaplicado, e as regras se mudam pela tela **Especialistas**.
Quando sai a última pessoa, o perfil fica com um usuário de reserva `reserva-<perfil>` (o Lobot não aceita perfil
vazio, e assim as regras não se perdem); esse usuário não aparece nas telas. As sugestões da tela inicial seguem as
ferramentas do perfil. Ao gravar, a tela guarda a versão anterior em `perfis.yaml.bak` e recusa o que o Lobot não
aceita (um e-mail em dois perfis, por exemplo). Perfis `teste-*` não aparecem. Ninguém pode mudar o próprio perfil nem
remover o próprio acesso por ali.

## Especialistas (tela de admin)
Em **Especialistas** (link no topo, só para o perfil `admin`; os outros nem veem o link, e a API responde 403) dá para:

- criar um especialista novo ou editar um existente: nome, instruções, módulos, lojas, se vê margem / faturamento /
  vendedores / descontos, código de vendedor. Sem **faturamento** (`ver_faturamento: false`, trava do Lobot), as
  respostas saem sem valores vendidos em R$ nem % de participação nas vendas (só quantidades, pedidos, estoque e
  prazos) e ferramentas como `faturamento_margem` ficam bloqueadas. Use para gerente de loja e logística;
- liberar ferramentas, uma a uma ou "todas dos módulos". Cada ferramenta diz o que mostra, e aparece em vermelho a que
  o Lobot bloquearia nesse perfil mesmo liberada (ex.: `faturamento_margem` num perfil de vendedor);
- colocar pessoas no especialista (a conta é criada na tela Usuários);
- apagar um especialista sem ninguém (o `admin` não pode ser apagado);
- ver o **histórico**: quem mudou o quê e quando (entradas e saídas de pessoas também). Fica na tabela
  `historico_perfis` do mesmo SQLite das conversas e não é apagado com elas.

Ao salvar, as pessoas daquele especialista já seguem a regra nova na pergunta seguinte. As instruções orientam o
especialista, mas o que garante o bloqueio são as ferramentas e as travas (margem, vendedores, descontos, lojas).

## Perguntas sugeridas
Na tela inicial (conversa vazia), cada pessoa vê uma saudação com o primeiro nome (tirado do e-mail) e cards com
perguntas prontas do **grupo do especialista** dela: `vendedor` (todos os `vendedor-*`), `gestor` (todos os
`gestor-*`), `logistica`, `compras`, `financeiro`, `fiscal` e `admin` (diretoria). Clicar envia a pergunta;
se ela tiver um trecho entre [colchetes], vai para o campo de texto com o trecho selecionado para a pessoa completar.

As sugestões ficam na tabela `lobot_sugestoes` do mesmo SQLite das conversas (criada sozinha na primeira vez que o chat
sobe, com as sugestões iniciais; não há migration para rodar). A pessoa só recebe as ativas do próprio grupo; só o
admin cria, edita, ativa/desativa, exclui e reordena, na aba **Sugestões** da tela Especialistas, que também mostra os
cliques e o histórico. O botão **Testar** abre o chat respondendo com as travas de um perfil daquele grupo (só admin;
a conversa fica salva no nome do admin, com "[Teste · …]" no título).

## Próximas perguntas
Embaixo da última resposta aparecem 2 ou 3 chips de continuação ("Ver por loja", "Comparar com o mês passado"). O
modelo os escreve no fim da resposta num bloco `<proximas>[...]</proximas>`, que o servidor tira do texto antes de
devolver e salvar (não há streaming, então o bloco nunca chega à tela nem ao relatório); bloco malformado é ignorado
e vai para o log. Os chips ficam na coluna `proximas` da tabela `mensagens` (reaparecem ao reabrir a conversa).
"Montar relatório disso" só pode aparecer a partir da 3ª resposta com dados e abre o Montar relatório.

Cada clique vai para `lobot_proximas_cliques` no nome de quem clicou. Na aba **Sugestões** da tela Especialistas, o
admin liga/desliga os chips por especialista (`lobot_proximas_config`, padrão ligado), vê os mais clicados dos
últimos 30 dias e roda um teste de ponta a ponta (perguntas em sequência respondidas como o especialista, com aviso
de bloco vazado e de chip fora do acesso).

## Linha de fonte
Embaixo de cada resposta com dados aparece "Fonte: CISS – Vendas · 01/12/2026 a 21/12/2026 · Todas as lojas ·
consultado às 14:03". Ela é montada pelo Lobot a partir da consulta que de fato rodou (período com datas absolutas,
lojas já com a restrição do perfil, filtros que a IA escolheu, nº de registros e horário) e chega ao chat no `_meta`
do resultado da ferramenta, fora do texto. Resposta sem consulta não tem linha. Consultas com recortes diferentes
viram "CISS · 2 consultas · ver detalhes". Clicando, abrem os detalhes de cada consulta; o SQL e os parâmetros
aparecem só para o admin (o servidor tira para os outros). A leitura é direta no DB2 do CISS, então o horário é o da
consulta; se um dia vier de cópia, o Lobot preenche `dadosDe` e a linha mostra "dados de DD/MM às HH:MM" (em alerta
depois de 24h).

Nomes das origens e dos filtros ficam em `lib/fontes.ts`. As fontes ficam na coluna `fonte` da tabela `mensagens`
(voltam ao reabrir a conversa); o Montar relatório não leva as fontes. A IA recebe o
"Recorte consultado" na frente de cada resultado, para citar o período e as lojas certos.

## Skills
Numa conversa com respostas com dados aparece "⚡ Gerar skill": a IA lê as perguntas, as respostas e as consultas e
monta um roteiro reutilizável (nome, descrição e passos), trocando o período e as lojas fixos por `{período}` e
`{lojas}` (`lib/skills-gerar.ts`; sem a chave da API, os passos são as próprias perguntas). A pessoa revisa em
`/skills/nova` e salva. Na tela inicial, "Minhas skills" lista as dela e as publicadas para o especialista dela;
ao rodar, ela escolhe o período (com datas de Manaus) e as lojas do perfil, e a skill vira a primeira mensagem de uma
conversa nova, respondida com uma seção por passo (mais rodadas de consulta e de texto).

Ficam na tabela `lobot_skills` do SQLite. Cada pessoa vê, edita e apaga só as suas (máx. 50); na aba **Skills** da
tela Especialistas o admin vê todas, com o dono e os usos, e publica uma skill para um especialista inteiro. A skill
entra como mensagem do usuário e roda com o perfil de quem usa: não libera nenhum dado a mais.

## Microfone
O botão 🎤 ao lado do campo transforma a fala em texto com o reconhecimento de voz do próprio navegador (Web Speech
API, pt-BR; `app/microfone.tsx`). O texto vai para o campo para a pessoa conferir e enviar; nunca envia sozinho. No
Chrome/Edge o áudio é transcrito pelo Google e no Safari pela Apple (dados do CISS não vão junto); o Firefox não tem.

O navegador só libera o microfone em site seguro (HTTPS ou `localhost`). Pelo endereço `http://172.29.0.150:3065`
o botão nem aparece; por enquanto, teste abrindo `http://localhost:3065` no próprio servidor. Para todo mundo usar,
o chat precisa de HTTPS (ex.: `tailscale serve`, ou um proxy com certificado interno).

## Tour guiado
No primeiro acesso aparecem 4 balões (campo de pergunta, Montar relatório, histórico e uma dica final), meio
segundo depois de a tela inicial carregar. Dá para pular a qualquer momento, e clicar num card ou começar a digitar
também fecha o tour. Textos, ordem e seletores ficam em `lib/tour.ts`; o componente é `app/tour.tsx`, sem biblioteca.
Elemento que não está na tela tem o passo pulado; no celular, o passo do histórico aponta para o ☰.

O que cada pessoa já viu fica na tabela `lobot_tour` do SQLite (`tour_versao_vista`, `tour_visto_em`), por e-mail:
quem viu não vê de novo, nem em outro computador. Para todo mundo ver de novo, suba `TOUR_VERSAO` em `lib/tour.ts`.
O "?" no topo do chat mostra o tour outra vez, e o admin tem **Resetar tour** em cada usuário da tela Usuários.

## Título automático
O título de cada conversa no histórico é um tópico curto que a IA tira da conversa ("Faturamento da Manoa em
dezembro"), no lugar da primeira pergunta. É refeito na 1ª, 3ª e 6ª pergunta, em segundo plano, depois que a resposta
já foi entregue (`lib/titulos.ts`); se der erro, o título fica como estava. Usa `CLAUDE_MODEL_TITULO` do `.env.local`,
ou o `CLAUDE_MODEL`.

## Acrescentar enquanto pensa

Enquanto o Lobot está analisando, o campo continua aberto: o que a pessoa escrever (botão **Acrescentar** ou Enter) entra na análise em andamento, na próxima rodada de consultas ou antes da resposta final. Se a resposta já tinha ficado pronta, ela é refeita levando a informação em conta.

- No máximo 3 acréscimos por pergunta, de até 1000 caracteres cada.
- Cada pedido só aceita acréscimos de quem o fez. Os acréscimos ficam na memória do processo do chat enquanto a resposta é gerada e somem quando ela termina (vale até 10 min).
- Na conversa salva, os acréscimos usados aparecem na pergunta com `+` na frente.
- Se o acréscimo chegou tarde demais (a resposta já tinha terminado), ele volta para o campo com um aviso, para mandar como nova pergunta.

### Parar

O botão **Parar** aparece ao lado de Acrescentar enquanto o Lobot pensa. A chamada à IA é cancelada na hora e nenhuma consulta nova começa (uma consulta ao CISS que já esteja rodando termina, mas o resultado é descartado). Nada é salvo na conversa, e a pergunta volta para o campo, com os acréscimos, para ajustar e enviar de novo. Se a resposta já estava pronta, ela aparece normalmente.

## Fotos e arquivos

Botão 📎 ao lado do microfone; também dá para colar um print (Ctrl+V) ou arrastar o arquivo para a janela. Os anexos aparecem como etiquetas acima do campo (✕ tira) e, na conversa, como miniatura ou nome do arquivo (clicar abre).

| Tipo | Como a IA lê |
|---|---|
| Foto (JPG, PNG, WEBP) | Vê a imagem. A tela reduz a foto antes de subir (lado maior 1600 px). |
| PDF | Lê o texto e as imagens das páginas (até 100 páginas). |
| Excel (.xlsx) e CSV | Vira tabela de texto no servidor (abas ocultas ficam de fora; corta em 2000 linhas, com aviso). |
| .txt | Texto. |

- Limites: 10 MB por arquivo (foto até 5 MB), 5 por pergunta, 10 por conversa.
- Ficam no servidor, na pasta `arquivos` ao lado do SQLite das conversas (ou `ARQUIVOS_DIR` no `.env.local`); a tabela `lobot_arquivos` diz de quem é cada um. Nada vai para o Supabase.
- Só o dono e o admin abrem um arquivo. O tipo é conferido pelo conteúdo, não só pela extensão.
- Apagar a conversa (ou a limpeza de 90 dias, ou remover o acesso da pessoa) apaga os arquivos dela. Anexo que subiu e não foi enviado some em 24 h.
- A IA continua vendo os arquivos nas perguntas seguintes da conversa (com cache, para sair mais barato). O conteúdo dos arquivos é tratado como dado, não como instrução, e não muda o que o perfil pode ver.
- Montar relatório e skills não usam os arquivos.
- Biblioteca de Excel: `exceljs` (JS puro). Na atualização que trouxe os arquivos, rode `npm install` no servidor.

## Conversas salvas
Cada pergunta e resposta é gravada num SQLite **no servidor** (`dados\conversas.sqlite` dentro de
`C:\apps\lobot-chat`, ou o caminho em `CONVERSAS_DB`): os números do CISS não saem da rede da Lobato.
- Cada pessoa vê só as próprias conversas, na barra à esquerda do chat (no celular, botão ☰), e pode apagá-las.
- O admin abre as de qualquer um em **Usuários → Conversas** (só leitura).
- Conversa parada há mais de **90 dias** é apagada sozinha; remover o acesso de alguém apaga as conversas dela.
- A pasta `dados` está no `.gitignore`: o `git pull` não mexe nela. Inclua-a no backup do servidor.

## Atualizar
- **Lobot** (ferramenta nova, ajuste): copie os arquivos novos para `C:\apps\lobot`, rode `npm run build` e
  `pm2 restart lobot-chat` (as sessões do Lobot reabrem com o código novo).
- **Chat**: a pasta `C:\apps\lobot-chat` está ligada ao GitHub (branch `master`). Depois do push, no PowerShell do servidor:
  ```
  cd C:\apps\lobot-chat
  git pull
  npm install        # só quando mudar package.json (dependência nova)
  npm run build
  pm2 restart lobot-chat
  ```
  Mudança no `.env.local` (chave, `LOBOT_MODULOS`) só precisa do `pm2 restart lobot-chat`.
  Se o navegador mostrar a versão antiga, recarregue com Ctrl+F5.

## Problemas comuns
| Mensagem | Causa |
| --- | --- |
| "O Lobot não abriu para fulano@..." | E-mail fora do `perfis.yaml`, ou `LOBOT_DIR` errado, ou Lobot sem `npm run build` |
| "ANTHROPIC_API_KEY não está definida" | Falta a chave no `.env.local` (depois de corrigir: `pm2 restart lobot-chat`) |
| "PASSWORD INVALID" na resposta | Senha do DB2 desatualizada no `.env` de `C:\apps\lobot` |
| Login recusado | Usuário não criado no Supabase, ou senha errada |
