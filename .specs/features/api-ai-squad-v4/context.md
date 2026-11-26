# api-ai-squad-v4 — Decisões do usuário (discuss)

Data: 2026-10-05. Fonte: `source-spec.md` (cópia de `# Especificação – API do Orquestrador de.md`, 03/10/2026).

| ID | Pergunta | Decisão |
| --- | --- | --- |
| D-1 | Onde a nova versão vive? | **Novo app lado a lado: `apps/api-ai-squad-v4/`.** O `apps/api-ai-squad` atual fica intacto e segue em produção até a troca. Nada do app atual é importado. |
| D-2 | Como mapear Workflow/Participant/Method no `ai_crew`? | **Squad = Workflow.** Workflow = `squad` + `squad_version` publicada; etapa = `squad_phase`; participante = `expert` + `expert_version`; método = `method` + `method_version`; `allowed_methods` derivado de `squad_phase.participants` (role_id) → `squad_expert` (role_id → expert) → `expert_method`. O que falta vira **tabela de extensão** no `ai_crew`, com default seguro. |
| D-3 | Rotas de escrita `/catalog/*`? | **Implementar, respeitando os invariantes da v3**: versões `draft`/`published`, no máximo um rascunho por identidade (INV-08), versão publicada imutável (trigger INV-10), ponteiro `published_version_id`. Publicar = nova versão `published` (vN+1) + mover o ponteiro. |
| D-4 | Tenant | **Escopo de leitura por tenant**: catálogo e dossiês visíveis = acervo compartilhado (`tenant_id IS NULL`) + o do tenant do token; em colisão de slug o do tenant vence (mesma regra do `scoping.resolver` atual). Runs e dossiês novos gravam `tenant_id`. Desvio consciente da seção 15 da fonte ("multi-tenancy fora do escopo"): é isolamento de leitura, não multi-tenancy de infraestrutura. |

## Conflitos spec × schema resolvidos pela regra "o schema vence" (seção 8 da fonte)

| ID | Conflito | Resolução |
| --- | --- | --- |
| C-1 | Spec usa UUID em tudo; `ai_crew` usa `BIGINT GENERATED ALWAYS AS IDENTITY` | Ids de catálogo e dossiê são `int` no domínio (`ExpertId`, `MethodId`, `SquadId`, `DossierId`). Só as **tabelas novas** (runs, passos, artefatos…) usam UUID v7. `runs.dossier_ids` vira `bigint[]`. |
| C-2 | `Workflow.key/version` | `key` = `squad.slug`; `version` = `squad_version.version`; "ativa" = `squad.published_version_id`. Não há `is_active` por versão: ativar versão N = mover o ponteiro. |
| C-3 | `Participant.key`, `system_prompt`, `model_id`, `max_tool_calls` | `key` = `expert.slug`; `system_prompt` = `expert_version.persona` (+ extensão opcional); `model_id` = `expert_version.model` se preenchido, senão deployment padrão de participante da configuração; `max_tool_calls` = extensão (default da config). |
| C-4 | `Method.output_schema`, `instructions`, `uses_dossier` | `instructions` = `method_version.body`; `output_schema` = extensão (default: schema genérico `{"type":"object"}` com campo de texto); `uses_dossier` = `expert_version.uses_dossiers` (o banco guarda no participante, não no método). |
| C-5 | `WorkflowStep.goal`, `completion_criteria`, `max_delegations` | `goal` = `squad_phase.task` (fallback `name`); `completion_criteria` = `squad_phase.gate` (+ extensão); `max_delegations` = `squad_phase.budget` (fallback default da config). |
| C-6 | Dossiê com `status` de ingestão, documentos e chunks com embedding | Dossiê = `ai_crew.dossier` (+ `dossier_version`). Status de ingestão, documentos e chunks (`vector(N)`, `tsv`) são **tabelas novas**. Fatias existentes (`dossier_slice_version.body`) são ingeridas como documentos. |
