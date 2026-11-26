# Decisões do usuário (16/10/2026)

- **D-1:** os commits `919aa8e` e `235cf64` ficam de fora. Eles são o mock se atualizando com a develop, e a platform já está à frente: 104 arquivos já estão iguais, e em 12 o mock tem uma versão mais antiga que a platform.
- **D-2:** as artes `h-NNN`/`m-NNN` entram com o front completo **e** uma migration na v4 que regrava `avatar_url`. Isso não pode quebrar as imagens que já estão no banco.
- **D-3:** o arquivar/excluir em lote do Studio entra com o front **e** com rotas novas na v4 (lista de arquivados e purge). O porte é feito sobre o Studio atual da platform (`/squad/v1/*`), e não com a cópia dos arquivos do mock (que chama `/squad/v3/*` e tem versões antigas do Studio).
- **Regra geral:** onde a platform estiver à frente, ela prevalece. Do mock vem só o delta do commit (o merge de 3 vias usa como base o pai do commit no mock).
