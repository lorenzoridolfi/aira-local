# Context — decisões do usuário (discuss)

Gray areas resolvidas antes de finalizar a spec (2026-07-08):

## D1 — Estratégia de armazenamento/roteamento
**Escolha:** Lista demográfica livre (opção "correta").
Criar uma lista free-form paralela (ex.: `atributos_demograficos`) percorrendo todas as camadas (schema de saída V3, prompt, correção, persistência, response schema, tipos front, ficha, PDF). O atributo custom aparece na seção **"Dados demográficos"** — lugar semanticamente correto.
**Rejeitadas:** (B) reusar bucket comportamental — descartada porque exibiria o custom sob "Dados comportamentais"; (C) bucket genérico "personalizados" — descartada por criar seção nova em vez de manter em demográficos.
**Padrão a espelhar:** `atributos_comportamentais` (feature `persona-ficha-dados-comportamentais`, D-COMP-01) — mesma mecânica de lista livre `rótulo: valor`.

## D2 — Alcance  (REVISADO 2026-07-08)
**Escolha atualizada:** **Demográfico custom + firmográfico custom**.
Comportamental custom já funciona (fora de escopo). O usuário pediu para **trazer o firmográfico** ao escopo — inclui corrigir o gate case-sensitive `tipo_publico=="B2B"` (`persona_dados.py:268`, mem. `project_pdf_b2b_firmografico_case_gate`) que gateia a seção "Dados firmográficos".

**Firmográfico — estratégia de baixo risco (descoberta na análise):** um atributo firmográfico **custom** tem `id` **fora** de `B2B_IDS` (`map-atributos-to-chips.ts:4-10`). Logo, roteamos **só os custom** (`category="b2b"` e `id ∉ B2B_IDS`) para uma categoria nova `firmograficos` no payload; os B2B **padrão** (`id ∈ B2B_IDS`) continuam indo para `demograficos` (preserva `_inferir_tipo_publico` e o mapeamento p/ campos fixos). O custom aparece na seção **"Dados firmográficos"** (não demográficos).

> Nota: sem esta expansão, o firmográfico custom **vazaria** para a seção demográfica (porque o frontend hoje funde `b2b`→`demograficos`). A expansão corrige o roteamento.

**Ainda fora de escopo:** comportamental custom (já funciona); tornar editáveis os campos B2B fixos (`B2BPersonaV3`).
