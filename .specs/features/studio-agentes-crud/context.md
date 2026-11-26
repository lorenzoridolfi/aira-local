# Decisões do usuário — CRUD de agentes do Estúdio

Coletadas em 2026-09-24, antes da spec. Cada uma fecha uma bifurcação que mudava
materialmente o trabalho.

| # | Pergunta | Decisão |
|---|---|---|
| **D-1** | Onde persistir o agente autorado? | **`ai_crew.expert`** — o mesmo caminho do squad autorado (`studio-persistir-squad-autorado`): identidade + versão, com `tenant_id`/`created_by`, reaproveitando `writer`, `versioning`, `scoping` e `validators`. |
| **D-2** | Quem autora, e de quem é o agente? | **Só `mjv-admin`, acervo compartilhado.** Todo agente nasce e permanece com `tenant_id IS NULL`. Nenhum cliente autora. Gate de UI **e** gate de servidor. |
| **D-3** | O que significa excluir? | **Arquivar (soft) + bloquear se em uso.** Some das listas; squads que o referenciam seguem íntegros. Agente escalado por algum squad responde **409** com a lista. |
| **D-4** | O agente autorado precisa rodar sessão nesta entrega? | **Não.** O motor continua lendo `crew.crew_*` / arquivos. Sem projeção `ai_crew → crew`. |
| **D-5** | Ingestor × painel: quem vence? | **O banco passa a ser a fonte de verdade dos agentes.** Criação e leitura falam com o banco, não com `.md`. |
| **D-6** | Versionamento draft/published | **Salvar publica direto.** Cada Salvar que muda conteúdo cria uma versão já `published`. Sem gesto de "Publicar" e sem estado intermediário. |
| **D-7** | Como chegam os vínculos de método/dossiê? | **Front envia explícito; servidor valida.** O corpo traz `methodBindings`/`dossierBindings`; o servidor recusa a transação inteira se algum slug não existir ou não for visível. Sem parser de markdown no caminho de escrita. |
| **D-8** | De onde a tela lê a lista? | **Rota nova autenticada do estúdio.** `GET /squad/studio/agents`. `/squad/catalog/profiles` fica como está. |
| **D-9** | Alcance de "tudo vem do banco" | **Só o estúdio.** `/canvas/library/agents` continua em `/squad/catalog/profiles`; o motor, inalterado. |
| **D-10** | Ingestão de `crew_data/library/agents/*.md` | **`ingest_ai_crew.py` para de ingerir `expert`.** A carga inicial dos 22 já está no banco; os `.md` ficam como legado. |
| **D-11** | Avatar e apresentação | **Fallback aceito nesta onda.** Agente novo cai no DiceBear; os 22 do corpus seguem pegando a ilustração de `crew.experts`. Sem coluna de avatar, sem upload. |
| **D-12** | Arquétipos cobertos | **Os cinco de `ARCHETYPES`** (`expert`, `thinking-lens`, `evaluator`, `synthesizer`, `stakeholder`) — o que a ficha já oferece e o `CHECK` do banco já aceita. Personas ficam fora (outro serviço). |

## Consequências que as decisões impõem, e que a spec precisa tratar

1. **D-9 cria divergência entre duas telas.** `/canvas/studio/agents` passa a ler
   `ai_crew.expert`; `/canvas/library/agents` segue em `crew.crew_agents`. O mesmo agente
   editado no estúdio aparecerá **desatualizado na biblioteca**. É aceito nesta onda e
   registrado como risco, não como defeito.

2. **D-6 esbarra na INV-10.** A migration `8b1e4c9a2d70_ai_crew_publicada_imutavel`
   instala um trigger que RECUSA `UPDATE`/`DELETE` em linha de versão já `published`. Logo
   "salvar publica direto" só pode significar **nova versão publicada a cada mudança de
   conteúdo** — nunca reescrita no lugar.

3. **D-2 quebra a regra de `created_by` do escritor de squad.** `writer.SlugEmUso` recusa
   escrita quando `created_by` difere do autor atual. Para um acervo **compartilhado e
   curado pela MJV** isso trancaria todo agente ao primeiro admin que o tocasse — e os 22
   ingeridos têm `created_by IS NULL`, o que trancaria todos eles. Em agente, `created_by`
   é **rastro de autoria, não cadeado**.

4. **D-7 + a rota autenticada mudam o que sai do serviço.** A ficha precisa editar a
   `persona`, que hoje **nunca** deixa o backend (`AgentProfile` a omite de propósito
   porque `/squad/*` é publicado pelo ALB sem auth). Ver Risco R-1 da spec.
