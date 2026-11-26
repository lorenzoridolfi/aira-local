# Regras de negócio — Fase 1 (MVP Aira)

**Para quem é este documento:** pessoa da área de inovação responsável por validar o que a plataforma deve fazer na Fase 1, **sem precisar entender a parte técnica**.

**Como usar:** leia cada regra e marque em uma das três colunas:

- ✅ **Confere** — a regra está correta como descrita
- ✏️ **Ajustar** — a regra está quase certa, mas precisa mudar algo (escreva ao lado o que mudar)
- ❌ **Remover / não é assim** — a regra não deve existir ou está errada

Dúvida sobre o **porquê** de uma regra? Pergunte. Dúvida sobre **como** será feito? Isso é escopo técnico, não precisa validar aqui.

---

## 1. Contexto em uma página

A Aira substitui parte do ciclo de pesquisa com usuários (recrutar, entrevistar, analisar) por um fluxo assistido por IA: o pesquisador descreve um público-alvo, a IA gera **personas sintéticas** coerentes com esse público, conduz **entrevistas automatizadas** com elas, e produz uma **síntese** dos resultados. Tudo dentro de **workspaces** colaborativos que podem ter uma **base de conhecimento** própria (documentos anexados que a IA consulta).

**O que entra na Fase 1:** cadastro, workspaces, base de conhecimento, chat, audiências, personas, pesquisas, síntese, publicação de artefatos (creations), onboarding, cobrança básica.

**O que NÃO entra na Fase 1:** relatórios executivos automáticos, integração com Notion/Miro/Figma, marketplace de personas, versões em outros idiomas, agentes que sintetizam sem revisão humana.

**Meta de saída:** 15 times beta, cada um concluindo ≥ 1 pesquisa completa, NPS ≥ 40, retenção de 50% na quarta semana.

---

## 2. Cadastro e acesso

### 2.1 Cadastro de time (tenant)

| #   | Regra                                                                                                                                            | Confere? |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| R1  | Cadastro pede apenas 3 campos: nome do time, e-mail, senha                                                                                       |          |
| R2  | O endereço do time (slug) é gerado automaticamente a partir do nome; se já existir, adiciona um número no final                                  |          |
| R3  | Ao se cadastrar, a pessoa já entra com **1 workspace de exemplo** pronto (1 audiência, 3 personas, 1 pesquisa concluída) para entender o produto |          |
| R4  | E-mail de verificação é enviado, mas **não bloqueia** o primeiro acesso                                                                          |          |
| R5  | O fluxo todo (formulário → dentro do app) deve levar ≤ 90 segundos                                                                               |          |

### 2.2 Login e sessão

| #   | Regra                                                                                                          | Confere? |
| --- | -------------------------------------------------------------------------------------------------------------- | -------- |
| R6  | Sessão dura 7 dias; é renovada silenciosamente antes de expirar (pessoa não é deslogada no meio do uso)        |          |
| R7  | Logout encerra a sessão em todos os dispositivos daquele usuário                                               |          |
| R8  | "Esqueci minha senha" envia link de redefinição por e-mail                                                     |          |
| R9  | Após 6 tentativas de login erradas seguidas do mesmo IP, o sistema bloqueia temporariamente (anti-força bruta) |          |

### 2.3 Papéis de acesso

| #   | Regra                                                                                                                                                             | Confere? |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| R10 | Existem **4 papéis canônicos** (decisão 2026-05-11 — ver `D:\Git\.tasks\roles-padronizacao-aira.md`): **customer-admin** (gerencia o próprio tenant — usuários, billing, perfil), **customer-member** (usa personas/quali dentro do tenant), **mjv-admin** (super-admin global da MJV — cross-tenant, define LLMs, atribui mjv-members), **mjv-member** (colaborador MJV escopado a 1+ tenants pelo mjv-admin via `mjv_scope_tenants`). Modelo legado "Admin/Researcher/Viewer" descartado. |          |
| R11 | Admin convida colegas por e-mail; o convite expira em **48 horas** e pode ser reenviado                                                                           |          |
| R12 | Ao aceitar o convite, a pessoa escolhe a própria senha; o papel e os workspaces já vêm pré-selecionados pelo admin                                                |          |
| R13 | Convite pendente pode ser revogado pelo admin                                                                                                                     |          |

---

## 3. Workspaces e base de conhecimento

### 3.1 Workspaces

| #   | Regra                                                                                                                                | Confere? |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| R14 | Workspace tem: nome (1–80 caracteres, obrigatório), descrição (até 500 caracteres, opcional), ícone e cor (escolhidos entre presets) |          |
| R15 | Admin e Researcher podem criar workspaces; Viewer **nunca** cria                                                                     |          |
| R16 | Excluir um workspace não apaga definitivamente (é "lixeira") e só é permitido se não houver pesquisa em andamento                    |          |
| R17 | Exclusão pode ser desfeita por 5 segundos (botão "Desfazer" no toast de sucesso)                                                     |          |

### 3.2 Upload de documentos (base de conhecimento / RAG)

| #   | Regra                                                                                                                   | Confere? |
| --- | ----------------------------------------------------------------------------------------------------------------------- | -------- |
| R18 | Formatos aceitos: **PDF, Markdown (.md), Word (.docx), CSV, texto simples (.txt)**                                      |          |
| R19 | Tamanho máximo por arquivo: **20 MB**                                                                                   |          |
| R20 | Limite por workspace na Fase 1: **50 arquivos**                                                                         |          |
| R21 | URL pública também pode ser anexada; o sistema extrai título + texto principal da página                                |          |
| R22 | Cada arquivo anexado passa por estados visíveis: **na fila → processando → pronto → falhou** (com mensagem explicativa) |          |
| R23 | Arquivo que falhou pode ser **reindexado manualmente** com 1 clique                                                     |          |

### 3.3 Chat do workspace (com base no conhecimento anexado)

| #   | Regra                                                                                                             | Confere? |
| --- | ----------------------------------------------------------------------------------------------------------------- | -------- |
| R24 | O chat responde em **tempo real** (respostas aparecem sendo digitadas)                                            |          |
| R25 | Toda resposta traz **citações** clicáveis do trecho e do documento de origem                                      |          |
| R26 | Histórico: as últimas **100 mensagens** de cada usuário são guardadas                                             |          |
| R27 | Botão "Limpar conversa" apaga o histórico **apenas do próprio usuário** (não afeta o que os outros membros viram) |          |
| R28 | Se não há nenhum documento anexado, o chat **não** chama a IA — mostra aviso pedindo para anexar material antes   |          |
| R29 | Cada usuário pode enviar até **20 mensagens por minuto** por workspace (anti-abuso)                               |          |

---

## 4. Audiências (público-alvo)

| #   | Regra                                                                                                                                                   | Confere? |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| R30 | Criar audiência é guiado por etapas: **Demografia → Personalidade (modelo OCEAN) → Valores (modelo Schwartz) → Conhecimento/expertise → Contexto**      |          |
| R31 | Apenas dois campos são obrigatórios: **Nome da audiência** e **Mercado-alvo**. Todo o resto é opcional                                                  |          |
| R32 | Durante a criação dá para gerar **1 persona de exemplo** para pré-visualizar; esse preview fica em cache por **5 minutos** para evitar estouro de custo |          |
| R33 | Audiência pode ser **duplicada** e editada; editar uma audiência **não altera** as personas que já foram geradas a partir dela                          |          |
| R34 | Não é possível excluir uma audiência que tem personas ativas vinculadas (o sistema pede para apagar as personas antes)                                  |          |
| R35 | Rascunho de audiência é salvo automaticamente a cada 10 segundos de inatividade                                                                         |          |

---

## 5. Personas sintéticas

### 5.1 Geração em lote

| #   | Regra                                                                                                                                                                                                                                   | Confere? |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| R36 | Pesquisador escolhe uma audiência e pede **de 1 a 50 personas** por lote                                                                                                                                                                |          |
| R37 | Cada persona gerada tem: demografia coerente com a audiência, traços de personalidade e valores dentro dos intervalos definidos, **narrativa de vida (200 a 400 palavras)**, **3 a 5 relacionamentos** e **timeline de 5 a 10 eventos** |          |
| R38 | O sistema detecta personas muito parecidas dentro do mesmo lote e **regera** automaticamente para garantir diversidade                                                                                                                  |          |
| R39 | O lote pode ser **cancelado** no meio; personas que já foram geradas **permanecem**                                                                                                                                                     |          |
| R40 | Antes de começar o lote, é mostrada uma **estimativa de custo em USD**; o custo real do lote deve ficar em no máximo **+15%** da estimativa                                                                                             |          |
| R41 | O progresso do lote é visível em tempo real ("X de N personas geradas")                                                                                                                                                                 |          |

### 5.2 Ficha da persona e edição

| #   | Regra                                                                                                                   | Confere? |
| --- | ----------------------------------------------------------------------------------------------------------------------- | -------- |
| R42 | A ficha da persona mostra, em abas: demografia, personalidade, valores, expertise, narrativa, timeline, relacionamentos |          |
| R43 | Persona pode ser **editada manualmente**; cada edição salva uma versão                                                  |          |
| R44 | O sistema guarda as **últimas 10 versões** da persona; qualquer uma pode ser restaurada com 1 clique                    |          |
| R45 | Persona editada ganha um selo "Editada" para diferenciar do output original da IA                                       |          |
| R46 | Persona pode ser **compartilhada via link público** somente-leitura; o link **expira em 7 dias**                        |          |

---

## 6. Pesquisa qualitativa

### 6.1 Montagem do roteiro

| #   | Regra                                                                                                                               | Confere? |
| --- | ----------------------------------------------------------------------------------------------------------------------------------- | -------- |
| R47 | Roteiro tem: título, objetivo, hipóteses (opcional), bloco de perguntas (**1 a 20 perguntas**) e respondentes (personas escolhidas) |          |
| R48 | Tipos de pergunta suportados: **aberta, Likert 1–5, múltipla escolha, ranking**                                                     |          |
| R49 | Antes de disparar a pesquisa em lote, é possível fazer um **pré-teste com 1 persona** para conferir o roteiro                       |          |
| R50 | Roteiro pode ser **duplicado**                                                                                                      |          |
| R51 | Depois que a pesquisa sai do estado "rascunho", não é mais possível editar as perguntas                                             |          |

### 6.2 Execução das entrevistas

| #   | Regra                                                                                                                                                                                           | Confere? |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| R52 | A pesquisa passa por estados: **rascunho → rodando → concluída / falhou / cancelada**                                                                                                           |          |
| R53 | O pesquisador vê o progresso em tempo real, por respondente                                                                                                                                     |          |
| R54 | Se a IA falhar em uma entrevista, o sistema **tenta novamente automaticamente (até 3 vezes)**; se ainda assim falhar, aquela entrevista vira "falhou" mas **a pesquisa continua** com as demais |          |
| R55 | Cancelar a pesquisa preserva as entrevistas que já tinham terminado                                                                                                                             |          |
| R56 | Cada persona entrevistada **só enxerga o próprio perfil** — nunca vê respostas das outras personas (para garantir respostas independentes)                                                      |          |
| R57 | Ao final, o custo total da pesquisa é exibido                                                                                                                                                   |          |

### 6.3 Síntese dos resultados

| #   | Regra                                                                                                                                                                                            | Confere? |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| R58 | Logo após todas as entrevistas, a síntese é gerada **automaticamente**, sem ação do usuário                                                                                                      |          |
| R59 | A síntese contém: **resumo por pergunta** + **agrupamento dos respondentes em 3 a 6 clusters**, cada cluster com nome sugerido, critérios distintivos, personas membros e citação representativa |          |
| R60 | O pesquisador pode **editar** blocos do resumo e renomear clusters; o sistema guarda as **últimas 5 versões** da síntese                                                                         |          |
| R61 | A síntese pode ser exportada em **PDF, Markdown, CSV e JSON**                                                                                                                                    |          |

---

## 7. Creations (artefatos publicáveis)

| #   | Regra                                                                                                                              | Confere? |
| --- | ---------------------------------------------------------------------------------------------------------------------------------- | -------- |
| R62 | Tipos de creation: **persona, pesquisa, cluster**                                                                                  |          |
| R63 | Cada creation tem título, descrição, tags e prévia                                                                                 |          |
| R64 | Creation é **imutável**: alterar a persona/pesquisa original **não altera** a creation já publicada (é uma foto do momento)        |          |
| R65 | Creation pode ser **anexada de volta à base de conhecimento** de um workspace com 1 clique (vira um documento consultável pela IA) |          |

---

## 8. Onboarding e ativação

### 8.1 Dados de exemplo

| #   | Regra                                                                                                                                                                  | Confere? |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| R66 | No primeiro login, o usuário vê um workspace de exemplo já preenchido (para entender o produto antes de criar o próprio)                                               |          |
| R67 | Um banner discreto informa: "Você está vendo dados de exemplo"                                                                                                         |          |
| R68 | Os dados de exemplo **somem progressivamente** conforme o usuário cria o próprio conteúdo (ex.: ao criar o primeiro workspace real, o workspace de exemplo é removido) |          |
| R69 | Dados de exemplo **não contam** em métricas de uso, custo ou funil de ativação                                                                                         |          |

### 8.2 Tour guiado

| #   | Regra                                                                                                             | Confere? |
| --- | ----------------------------------------------------------------------------------------------------------------- | -------- |
| R70 | Sequência fixa de 4 passos: **1) criar workspace → 2) definir audiência → 3) gerar personas → 4) rodar pesquisa** |          |
| R71 | Cada passo é um banner com CTA direto e botão "Pular"                                                             |          |
| R72 | Barra de progresso "X de 4" fica visível até todos os passos serem concluídos ou dispensados                      |          |

---

## 9. Configurações, membros e cobrança

### 9.1 Membros do workspace

| #   | Regra                                                               | Confere? |
| --- | ------------------------------------------------------------------- | -------- |
| R73 | Admin do workspace adiciona/remove membros do time e troca papéis   |          |
| R74 | Remover um membro **não apaga** o histórico de ações que ele já fez |          |
| R75 | Não é possível remover o **último admin** de um workspace           |          |

### 9.2 Uso e custos de IA

| #   | Regra                                                                                                                    | Confere? |
| --- | ------------------------------------------------------------------------------------------------------------------------ | -------- |
| R76 | Admin vê, por mês corrente: personas geradas, entrevistas concluídas, mensagens de chat, tokens totais, **custo em USD** |          |
| R77 | Ao atingir **80% do limite do plano**, é exibido um banner de alerta                                                     |          |
| R78 | Ao atingir **100% do limite**, novas chamadas à IA são **bloqueadas** com CTA para upgrade de plano                      |          |
| R79 | Economia por "cache de prompt" (respostas repetidas) é **descontada** do custo cobrado do cliente                        |          |
| R80 | A tabela detalhada de uso pode ser **exportada em CSV**                                                                  |          |

### 9.3 Escolha de modelo de IA

| #   | Regra                                                                                                    | Confere? |
| --- | -------------------------------------------------------------------------------------------------------- | -------- |
| R81 | Modelo padrão: **Claude Sonnet 4.6** (equilíbrio custo/qualidade)                                        |          |
| R82 | Admin pode trocar para **Haiku** (mais barato, pior qualidade) ou **Opus** (mais caro, melhor qualidade) |          |
| R83 | Trocar o modelo **só afeta gerações futuras**; personas antigas guardam registro de qual modelo as gerou |          |

---

## 10. Feature flags e eventos de ativação

### 10.1 Feature flags (liga/desliga funcionalidades)

| #   | Regra                                                                                                | Confere? |
| --- | ---------------------------------------------------------------------------------------------------- | -------- |
| R84 | Flags podem valer para **todo mundo (global), um time específico (tenant) ou um usuário específico** |          |
| R85 | Precedência: **usuário vence tenant, tenant vence global**                                           |          |
| R86 | Quando uma funcionalidade está desligada, ela **some da tela** (não fica só desabilitada/cinza)      |          |
| R87 | Alterar uma flag surte efeito em **até 5 segundos** para todos os usuários afetados                  |          |
| R88 | Toda alteração de flag é auditada: quem mudou, quando, valor anterior                                |          |

### 10.2 Funil de ativação (medição interna)

| #   | Regra                                                                                                                                                                                                                                              | Confere? |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| R89 | O produto registra 8 eventos por time: **primeiro login, primeiro workspace real, primeiro documento indexado, primeira audiência real, primeiras personas, primeira pesquisa iniciada, primeira pesquisa concluída, primeira creation publicada** |          |
| R90 | Há um **painel interno** (só para admins da plataforma Aira) que mostra onde cada time beta está no funil                                                                                                                                          |          |
| R91 | Se um time cria audiência mas **não inicia pesquisa em 72h**, um alerta é enviado para o fundador no Slack                                                                                                                                         |          |

---

## 11. Critérios de sucesso da Fase 1

| #   | Critério                                                                                                                      | Confere? |
| --- | ----------------------------------------------------------------------------------------------------------------------------- | -------- |
| R92 | **≥ 80%** dos 15 times beta concluem pelo menos 1 pesquisa completa (audiência → personas → entrevistas → síntese → creation) |          |
| R93 | **NPS ≥ 40** na pesquisa interna no dia 45                                                                                    |          |
| R94 | **Retenção semanal ≥ 50%** na quarta semana (time fez alguma ação em cada uma das 4 semanas do último mês)                    |          |
| R95 | Custo médio de IA por pesquisa completa: **≤ USD 2,50**                                                                       |          |
| R96 | **Zero bugs críticos** (perda de dado, vazamento entre times, queda da plataforma) por 2 semanas antes do lançamento da V2    |          |

---

## 12. Perguntas em aberto para a área de inovação

Use este espaço para registrar dúvidas, discordâncias ou regras que você acredita que estão **faltando** no documento. Exemplos de tipo de pergunta que cabe aqui:

- Algum limite numérico (ex.: 50 arquivos, 20 MB, 50 personas, 20 mensagens/min) parece errado para o perfil dos 15 times beta?
- Algum papel de acesso tem permissão que não deveria ter (ou não tem uma que deveria)?
- Algum estado/etapa da jornada (cadastro, audiência, pesquisa) está confuso ou pulando alguma coisa?
- Alguma regra que a área comercial ou jurídica já validou e que precisa entrar aqui?

1.
2.
3.

---

**Após preencher, devolver este documento para o time técnico.** Cada "✏️ ajustar" ou "❌ remover" vira um item de revisão no backlog antes do início do desenvolvimento.
