"""v3 do `api-ai-squad`: CRUD do acervo compartilhado do schema `ai_crew`.

Montada sob `/squad/v3` (ver `main.py`). Quatro entidades — `squads`, `agents` (tabela
`expert`), `methods` e `dossiers` —, cada uma com as mesmas seis rotas: listar, ler,
criar, atualizar, arquivar (`DELETE`) e restaurar. Spec, decisões e riscos em
`.specs/features/squad-v3-crud-ai-crew/`.

É o caminho ÚNICO de escrita do acervo compartilhado pela API (D-1): substitui o CRUD de
agentes de `feat/squad_studio_crud` (`/squad/studio/agents`), que não chegou a develop.

⚠ O gate de escrita é `mjv-admin` em `x-app-roles` (`v3/auth.py`). `/squad/*` é
publicado pelo ALB SEM passar pelo gateway (regra de prioridade 10), e headers forjados
direto no ALB não têm barreira aqui — a mesma pendência aceita em
`squad-sessoes-tenant-real-do-token` (D-3). A v3 AUMENTA o custo dela: é a primeira
escrita de acervo COMPARTILHADO. Ver R-3 da spec.

⚠ O que a v3 grava NÃO roda sessão: o motor lê `crew.crew_*` ou arquivos, não `ai_crew`.

⚠ **R-1, corrigido.** A versão anterior deste texto dizia que rodar
`scripts/ingest_ai_crew.py` depois de uma edição pela v3 **revertia a edição**. Não
reverte — a leitura do código mostra outra coisa, e a diferença importa para quem for
operar isso:

- o ingestor compara por slug com `crew_data/`, vê hash diferente e chama `criar_rascunho`
  (`versioning.py:6-19`), gravando `vN+1` com status **`draft`**;
- ele **não** reaponta `published_version_id`: o `_apontar_publicada` só roda quando
  `d.status == "published"` (`writer.aplicar:265-266`). A versão publicada pela v3 continua
  sendo a vigente, e a tela continua mostrando o que foi editado.

O dano real é outro, e é silencioso: o rascunho fantasma **ocupa a vaga do INV-08** (no
máximo um `draft` por identidade). O próximo `PUT` pela v3 não cria versão nova — ele
PROMOVE esse rascunho do ingestor (`escrita._gravar_versao:246-259`), e a resposta vem com
`acao: "publicar_rascunho"` em vez de `"nova_versao"`. Quer dizer: o conteúdo do arquivo e
o da tela se misturam numa versão só, sem ninguém pedir.

Verificado por leitura estática em 28/09, não contra Postgres. Ver `context.md` D-4 da spec
`studio-agentes-sem-mock`.
"""
