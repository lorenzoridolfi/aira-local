# Origem do corpus configurável por flag — Context

**Gathered:** 2026-07-28
**Spec:** `.specs/features/crew-corpus-fonte-configuravel/spec.md`
**Status:** Ready for design

---

## Feature Boundary

Uma env decide, no boot, se o corpus do motor (agentes, receitas, manifestos de time,
dossiês, métodos e artefatos visuais) é lido das tabelas `crew_*` do Postgres ou dos
arquivos em `crew_data/` + `data/squads/`. A flag troca a **origem** do dado — não o
contrato, não a política de erro, não o comportamento observável do motor.

Não faz parte: editar corpus pela API, sincronizar as duas fontes, cache, ou mudar o
schema das 14 tabelas `crew_*`.

---

## Implementation Decisions

### D-1 — Propósito do modo arquivo: dev local **e** emergência em produção

O modo `files` é de **primeira classe**, não um atalho de laboratório. Qualquer ambiente
— inclusive Fargate — pode rodar em arquivo se a ingestão falhar ou o corpus do banco
estiver defasado.

Consequências que a spec precisa carregar:

- A chave é liberada no secret de dev/homolog/prod, com valor declarado por ambiente.
- `crew_data/` e `data/squads/` **continuam obrigatoriamente dentro da imagem Docker**
  (hoje já estão: o `.dockerignore` não os exclui). Remover qualquer um deles passa a ser
  uma quebra de contrato desta feature.
- O gate de aceite roda os testes de comportamento do motor **nas duas origens**, não só
  na de banco.

### D-2 — Fail-loud nas duas origens: a flag troca a origem, não a política de erro

O leitor de arquivo preservado em `tests/corpus_files.py` é fail-soft em dois pontos, e
os dois voltam a ser fail-loud ao ser promovido para produção:

| Situação | Hoje (arquivo) | Alvo (as duas origens) |
|---|---|---|
| Pasta de dossiê ausente | devolve `""` — o agente perde a âncora factual em silêncio | `CorpusNotFound("dossiê", slug)` |
| Manifesto YAML inválido em `list_squads` | `except Exception: continue` — o time some do catálogo | erro nomeando o arquivo |

Motivo declarado pelo usuário: modo arquivo em produção com degradação silenciosa
reintroduz exatamente a classe de falha que a spec `crew-corpus-runtime-do-banco`
fechou — entregável vazio sem erro em lugar nenhum.

### D-3 — `CREW_CORPUS_SOURCE` é obrigatória, sem default

Segue a regra já vigente no serviço (`api-ai-squad-sem-defaults`): env ausente ou com
valor não reconhecido é erro de boot agregado, com o nome da chave e os valores aceitos.
Nenhum `db` implícito no código.

Custo aceito: a chave precisa entrar no secret `dev/aira/app` e no `.env` local **antes**
do deploy — senão a task não sobe. Isso é tarefa da spec, não descoberta em produção.

### D-4 — O leitor de arquivo é promovido de `tests/` para `src/`

`tests/corpus_files.py` (290 linhas) é literalmente o `engine/loader.py` anterior ao MR
!233, com adaptador async incluído. Ele vira código de produção; os testes passam a
importar de `src/`, para existir **uma implementação só**.

Isto **reverte explicitamente a decisão D-1 da spec `crew-corpus-runtime-do-banco`**
("nada de fallback de arquivo em `src/`, alguém acabaria ligando em produção"). A
reversão é consciente: agora ligar em produção é o objetivo, e o interruptor é
declarado, obrigatório e logado — não um `except` que cai de lado.

### D-5 — Derivada de D-2, **pendente de confirmação**: formato do texto do dossiê

O banco e o arquivo hoje produzem textos **diferentes** para o mesmo dossiê:

- Arquivo: `f.read()` cru — o frontmatter YAML (`dossier:`, `slice:`, `sources:`) vai
  inteiro para dentro do prompt do agente.
- Banco: frontmatter separado na ingestão; o texto é remontado como
  `### {filename}` + `_Fontes: …_` + corpo.

Se as duas origens têm de ser intercambiáveis em produção (D-1) e obedecer à mesma
política (D-2), o modo arquivo deve **separar o frontmatter e emitir o mesmo formato do
banco**. É o que a spec assume (`CSRC-05`).

Alternativa não escolhida: manter o texto cru no modo arquivo, aceitando que o mesmo
dossiê gere prompts diferentes conforme a flag — o que faria "trocar a origem" mudar o
resultado do motor, contra o objetivo declarado.

### Agent's Discretion

- Nome do módulo e da porta em `src/` (ex.: `corpus_source.py` × `adapters/corpus/`),
  desde que haja **um único ponto** de decisão da origem.
- Se a leitura de arquivo é feita a cada chamada ou memoizada por processo — decisão de
  design, medida antes; nenhum cache é obrigatório por esta spec.
- Formato exato da linha de log de boot que declara a origem ativa.

---

## Specific References

- `tests/corpus_files.py` — a implementação de arquivo a promover (inclui
  `bundle_from_files`, que já monta o `VisualBundle` na forma exata que a ingestão produz).
- `src/store_corpus.py` — a implementação de banco e o **contrato de referência** (7
  funções async + `CorpusNotFound` + `VisualBundle`).
- `src/engine/loader.py` — a fachada síncrona sobre `db.db_call`, exigida porque o runner
  roda em thread daemon fora do event loop.
- `tests/test_pg_corpus_runtime.py` (CORE-09) — o teste que instrumenta `open`,
  `os.listdir` e `os.path.isdir` para provar que o runtime não toca disco. Ele passa a ser
  o teste do modo `db`, e ganha um espelho para o modo `files` (que prova o inverso: zero
  consulta de corpus ao banco).

---

## Deferred Ideas

| Ideia | Por que fica fora |
|---|---|
| Comando/rota que compara arquivo × banco e reporta divergência de corpus | Ferramenta de operação útil, mas é feature própria. Esta spec só garante que as duas origens obedecem ao mesmo contrato. |
| Recarregar o corpus de arquivo sem reiniciar (watch/hot reload) | A flag é lida no boot. Hot reload de corpus é outra feature, com outros modos de falha. |
| Ingestão automática no boot quando o banco está vazio | Já recusada por duas specs anteriores: ingestão é passo operacional explícito. |
| Prazo de remoção da flag | O usuário escolheu modo de primeira classe (D-1), não transição. Não há data para matar o interruptor. |
