# Decisões do usuário — CRUD v3 do corpus `ai_crew`

Coletadas em 2026-09-25, antes da spec.

| # | Pergunta | Decisão |
|---|---|---|
| **D-1** | Relação com `origin/feat/squad_studio_crud` (Lucas, 24/09: CRUD de agentes em `/squad/studio/agents` + migration `d1a4b7e92c05` com `archived_at` só em `expert`) | **A v3 é o caminho único.** As quatro entidades ganham o mesmo contrato sob `/squad/v3`; a rota de agentes da v3 **substitui** `/squad/studio/agents`. As decisões D-2, D-3 e D-6 da spec dele são reaproveitadas. A migration de arquivamento passa a cobrir as quatro identidades e **substitui** a `d1a4b7e92c05`, o que exige alinhar com o Lucas antes do merge. |
| **D-2** | O que o `DELETE` faz? | **Arquivar + 409 se estiver em uso.** É soft delete (`archived_at`/`archived_by`), o registro some das listas, e existe `restore`. Hard delete é inviável: as arestas usam `RESTRICT` e o trigger INV-10 recusa `DELETE` em versão publicada. |
| **D-3** | Que versão o salvar gera? | **Publica direto.** Toda mudança de conteúdo gera `vN+1` já `published` e reaponta `published_version_id`. Salvar sem mudança devolve `inalterado`. Não existe o gesto de "Publicar". <br>⚠ **Superada em parte em 28/09/2026** (`studio-salvar-fases-v3`, D-8, pedido do usuário): o `PUT` não muda mais status. Rascunho vigente é reescrito e continua `draft` (`acao=salvar_rascunho`); só a publicada gera `vN+1` publicada. O rascunho deixou de ser promovido porque o `Continuar` do Estúdio publicou o `decision-council` sem ninguém pedir. |
| **D-4** | Quem escreve, e de quem é o registro? | **Só `mjv-admin`, no acervo compartilhado.** A escrita exige o papel no **servidor** (403). Tudo nasce e vive com `tenant_id IS NULL`. Para ler basta estar autenticado. |

## Decisões tomadas por padrão (sem pergunta, revisáveis)

| # | Decisão | Por quê |
|---|---|---|
| **P-1** | A v3 só enxerga o acervo compartilhado (`tenant_id IS NULL`). Os squads do cliente, gravados pelo `PUT /squad/studio/squads/{slug}`, não aparecem na v3. | É consequência de D-4. Misturar os dois exigiria as regras de posse do Estúdio (`SlugEmUso`, D-5 daquela spec) numa rota que não as tem. |
| **P-2** | `model` (agente) e `quality_gate_judge_model` (squad) **não entram no contrato**: nem saem na resposta nem são aceitos no corpo. Uma versão nova **herda** o valor da versão anterior. | Segue a regra do produto de nunca expor a LLM ao cliente (`test_nao_vaza_llm.py`). Aceitar o campo no corpo seria deixar o cliente escolher o modelo. |
| **P-3** | `persona` sai **só** no `GET /{slug}` do agente, nunca na lista. | É o R-1 da spec do Lucas: sem a `persona` não dá para editar o agente, e ela é o system prompt. |
| **P-4** | O PUT do dossiê precisa listar **todas** as fatias que já existem. Fatia ausente do corpo dá 422. | Remover fatia não tem caminho no schema: o trigger INV-10 bloqueia o `DELETE` em cascata das versões publicadas. É melhor recusar alto do que ignorar em silêncio. |
| **P-5** | "Em uso", para o 409 do DELETE, significa que a **versão vigente** de uma entidade **não arquivada** faz referência. Versões antigas não contam. | Pela regra alternativa, "qualquer versão", um agente que saiu de um squad há 5 versões ficaria preso para sempre. |
| **P-6** | Só o backend entra. O front (`/canvas/studio/*`) continua como está. | O pedido é de endpoints. |
