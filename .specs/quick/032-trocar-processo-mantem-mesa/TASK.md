# 032 — Trocar o processo (template de fases) mantém a mesa visível

**Bug:** em `/canvas/studio/squads/:slug/workflow`, trocar o processo no `ProcessSelect`
(bloco "O processo") fazia sumir do bloco Agentes os participantes sugeridos pela LLM e os
escolhidos pelo autor.

**Causa:** `switchRecipe` (`use-studio-draft.ts`) troca a receita inteira e mantém
`squad.members`. Os membros apontam para `roleId`s do processo ANTIGO; o `CastSection` desenha
uma linha por papel da receita NOVA (`roles.flatMap`), então quem não tem papel lá some — e a
validação ainda os acusa como erro ("ocupa o assento X, que o processo não declara").

**Conserto:** no `switch`, os papéis do processo antigo que têm alguém sentado e não existem no
novo vão junto para a receita nova (mesmo gesto do "Adicionar" da mesa, `comAssento`).

**Done when:** após `switchRecipe`, todo `member.role` existe em `recipe.roles`; papéis vazios do
processo antigo não são carregados; desfazer volta à receita anterior.
