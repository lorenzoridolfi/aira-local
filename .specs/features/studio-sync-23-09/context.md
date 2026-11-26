# Decisões deste porte

## D1 — O snapshot de 23/09 do mock traz um defeito, e não o importamos

**Origem:** medido nesta sessão (23/09/2026), confirmado no próprio mock.

`ComposeView@a83b6ac` declara `voltaParaOPlano` e o botão "Voltar ao Workflows",
mas o estado recebe `false` em três pontos e **`true` em nenhum**. Consequência:

- `voltarAoWorkflow` (`voltaParaOPlano && squad`) nunca renderiza;
- `terminouEdicao` começa com `if (!voltaParaOPlano) return;` — terminar a ficha
  do agente nunca volta ao plano.

O que orfanou: a decisão de 22/09 tirou o "Editar" do assento (`CastSection`:
"Editar, que era o AGENTE, saiu em 22/09"), e o lápis era o único chamador. O
`ComposeView.test.tsx` do snapshot não foi reconciliado e segue clicando nele.

**Evidência, cada corrida isolada (sem disputa de CPU):**

| `ComposeView.test.tsx` | resultado |
|---|---|
| `develop` limpo, pré-porte | 74/74 verde |
| porte fiel ao snapshot | 85 testes, 9 vermelhos |
| **o próprio mock em `a83b6ac`** | 85 testes, **14 vermelhos** (superconjunto dos 9) |

**Decisão (usuário, 23/09):** o lápis da mesa **fica** no Plataform, onde já
funciona, e passa a ser quem liga `voltaParaOPlano` — a volta que o snapshot
desenhou passa a existir de fato. `CastSection.tsx` e `CastSection.level.test.tsx`
ficam na versão do Plataform (o delta neles era SÓ a remoção do lápis);
`PlanContent` mantém `onEditAgent` **e** ganha o `onOpenMethods` de 23/09.

Resultado: 91/91 nos dois arquivos, contra 74 em develop e 85−9 no porte fiel.

**Ao reportar isso para quem mantém o mock:** o conserto lá é ou reconciliar o
teste com a remoção do lápis, ou dar a `voltaParaOPlano` um chamador.

## D2 — A ordenação do acervo que o snapshot remove fica, como opcional

`KNOWLEDGE_SORTS` e os `sorts`/`sort`/`onSort` do `ShelfCommandRow` saem em
18/09 upstream. Métodos não passa mais (e perde o botão, como upstream quer),
mas a tela Conhecimento do Plataform já está no ar com a ordenação. As props
viraram opcionais em vez de sumir: o redesenho daquela tela não é este porte.

## D3 — O `KnowledgeDocPanel` de 23/09 foi para a cópia local do studio

A cópia em `studio/knowledge/` era idêntica à de `features/knowledge/` em 18/09
a menos de um import, então o delta aplicou limpo nela. O painel read-only que o
repertório do agente precisa chegou sem tocar a tela de produção.

## D4 — O `CodeBlock` do design system entrou no escopo

Não estava nas 26 dependências que o fechamento transitivo apontou: a ficha do
componente editável (R2) precisa de `onSave`/`onEditingChange` no `CodeBlock`
(`packages/aira-ui`), e só o `tsc` cobrou.
