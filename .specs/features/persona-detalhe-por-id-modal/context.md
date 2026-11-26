# Context — decisões do usuário (discuss)

## D1 — Onde vive o mapeamento `dados` → `PersonaProfile`?

**Escolha:** Contrato compartilhado.

O backend (api-personas) define um **DTO formal de resposta** para `GET /personas/{id}` (Pydantic
`response_model`) e passa a ser a **fonte única da verdade** do shape. O front alinha
`PersonaProfile` a esse contrato (mesmos nomes de campo; ajuste de `id` para string).

**Implicação:** a transformação snake_case-aninhado → contrato acontece no **backend**, num mapper
único (espelhando o padrão de `_resumo_fields`). O front consome o contrato direto, sem mapper próprio.

**Alternativas descartadas:**
- Mapper no front-end — colocaria a regra de apresentação no client e deixaria o backend devolvendo cru.
- Mapper no backend para o shape do front sem contrato formal — sem DTO documentado, frágil.

## D2 — Escopo

**Escolha:** Somente o modal de detalhes.

Trocar o painel de detalhe para `GET /personas/{id}` no clique + mapear no backend. A lista/mini-cards
(resumo via `_resumo_fields`) e seus descasamentos (`genero`/`ocupacao`) **ficam como estão**.

**Implicação registrada:** o resumo da lista continua snake_case e mock-dependente; isso é dívida
conhecida, fora desta entrega (anotar em STATE/CONCERNS se for tocar depois).
</content>
