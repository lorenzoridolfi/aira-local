# `studio/knowledge` — cópia local do explorador de conhecimento

A aba **Dossiês** do compor do Estúdio precisa de um `KnowledgeExplorer` que
aceite `header`, `corpusDocs`, `corpusFolders` e `agentsUsing` — o corpus
read-only entrando na mesma árvore dos documentos do cliente.

A versão em `src/features/knowledge/` não tem essas props, e atualizá-la mudaria
a anatomia da tela **Conhecimento**, que já está no ar (cards de documento viram
linhas, pastas ganham cards). A decisão foi preservar aquela tela: o Estúdio
ficou com esta cópia, e `features/knowledge/` seguiu intocada.

`knowledge-nav.ts` e `knowledge-upload.ts` NÃO foram copiados — são idênticos
nos dois lados e estes arquivos os importam de `@/features/knowledge/`.

**É duplicação consciente, e é dívida.** Quando a tela Conhecimento for
sincronizada com o mock, esta pasta some e o `ComposeView` volta a importar de
`@/features/knowledge/KnowledgeExplorer`. Correção de bug que valha para as duas
telas precisa ser aplicada nos dois lugares até lá.
