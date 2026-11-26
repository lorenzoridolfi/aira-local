# crew_data — os dados que o motor lê

O motor trata **markdown e yaml como dado**: receita, personas, dossiês, rubricas
e templates de entregável não são código, são arquivos que esta pasta guarda. Um
time novo entra aqui sem uma linha de Python.

> **Antes de editar qualquer coisa aqui, leia a próxima seção.** Quatro das cinco
> pastas são **cópia** de outro lugar, e uma edição feita direto nelas é
> silenciosamente desfeita no próximo `sync_crew_data.py`.

## O mapa da pasta

| pasta | o que é | fonte de verdade | onde editar |
| --- | --- | --- | --- |
| `engine/session-recipes/` | receitas: as fases da sessão, quem participa de cada uma, o que cada uma produz | skill vivo | **lá** |
| `library/agents/` | personas: viram o system prompt da lente | skill vivo | **lá** |
| `library/knowledge/` | `methods/` (repertório + as **rubricas** do quality-gate), `dossiers/<slug>/` (o lastro factual) e os índices `INDEX.md` / `SKILLS-MAP.md` | skill vivo | **lá** |
| `library/visual-artifacts/` | `readout-*.html` (template Jinja) + `readout-*.context.json` (o contrato do JSON que a síntese preenche) | skill vivo | **lá** |
| `squads/` | manifestos `<slug>.yaml`: ligam papel → agente, apontam a receita e configuram o quality-gate | **aqui** | aqui |
| `logs/` | saída, não dado: a captura de auditoria por sessão (`<sid>-logs.md`), criada só com `CREW_AUDIT_LOG=1` | — | não editar |

"Skill vivo" é `frontend/docs/_Testes_V1.8_Times_Agentes_Claude_Code/`. O espelho é
**one-way** (skill → crew_data), feito por `backend/sync_crew_data.py`; o
`--check` só relata a defasagem e sai com código 1, para caber em CI.

```bash
# em backend/, com a venv ativa
python sync_crew_data.py --check   # o que está defasado?
python sync_crew_data.py           # espelha
```

### Por que existem as duas cópias

`crew_data/` é o **default auto-contido** (clonar o repo e rodar já funciona), a
**baseline dos testes** do pytest e o **fallback** se o skill vivo não estiver no
disco. O skill vivo é onde o designer autora. Qual dos dois o motor lê agora
depende de `CREW_SKILL_DIR` — veja a tabela abaixo.

> **Distribuição só do motor:** quando o motor é publicado sozinho, sem o
> monorepo, o skill vivo não vem junto — `sync_crew_data.py` não tem origem e
> esta pasta passa a ser a **única** fonte. Aí sim edite direto aqui; a regra do
> espelho vale enquanto as duas cópias coexistem.

## O contrato de cada arquivo

O contrato campo a campo — o que uma receita, uma persona, um dossiê, um
entregável e um manifesto precisam ter — vive em **`<skill vivo>/kit/CONTRACT.md`**,
ao lado do validador que o cobra (`kit/validate_team.py`). Não está duplicado aqui
de propósito: contrato copiado é contrato que diverge do validador.

Para autorar um time novo há o `INGEST.md` do skill e as skills `/criar-time-aira`
e `/criar-agente-aira`.

## O que o ambiente reinterpreta

Esta é a parte que morde: **o que está declarado num arquivo daqui nem sempre é o
que roda.** Algumas variáveis de ambiente sobrepõem o arquivo, outras só entram
quando ele não declara nada — e a diferença importa.

| declarado aqui | variável | quem ganha |
| --- | --- | --- |
| toda esta pasta | `CREW_SKILL_DIR` | **o env**: aponta a raiz dos dados. Default = `crew_data/`; apontando ao skill vivo, esta pasta vira só fallback/baseline de teste |
| `squads/*.yaml` | `CREW_SQUADS_DIR` | **o env**: outra home de manifestos (o kit de handoff usa `teams/<slug>/manifest.yaml`, aninhado) |
| um manifesto existir | `CREW_HIDDEN_SQUADS` | **o env**: esconde do catálogo (`GET /api/squads`) sem desinstalar — quem pedir o slug direto ainda roda. Sem o env vale a lista default do `config.py` |
| `dossier:` do manifesto | `CREW_DOSSIER_MODE` | **o env**: `declared` respeita o que o card lista em "## Seus dossiês"; `legacy` concatena a pasta inteira e corta no teto |
| "## Seus instrumentos" do agente | `CREW_METHODS_MODE` | **o env**: `declared` injeta os métodos do card filtrados pelo modo da primitiva; `off` não injeta nenhum |
| primitiva `converge-decision-matrix` | `CREW_PHASE_JSON_SCHEMA` | **o env**: `auto` deixa a fase de pontuação sair em JSON schema; `off` força o caminho de texto |
| dossiê por ferramenta | `CREW_SPAWN_TOOLS` | **o env**: `off` desliga o function calling e o agente lê só o que foi injetado |
| `budget:` da fase | `CREW_SPAWN_WORD_CAP` | **a receita**: o env é só o teto usado onde a fase não declara `budget:` |
| `units:` da fase | `CREW_UNITS_PER_SPAWN` | **a receita**: o env é só o fallback onde ela não declara `units:` |
| (nenhum) | `CREW_PHASE_EFFORT` | **o env**: esforço de raciocínio por id de fase, ex. `2:low,5:high` |
| (nenhum) | `CREW_AUDIT_LOG` / `CREW_AUDIT_LOG_DIR` | **o env**: liga a captura em `logs/` e a rota `GET /api/sessions/{sid}/logs.md` |

Regra de leitura da tabela: onde o env ganha, editar o yaml não muda nada até
alguém tirar a variável.

### Onde está o resto das variáveis

As outras ~40 (`CREW_LLM_*`, tetos de dossiê/prior, `CREW_MAX_WORKERS`,
`CREW_SYNTH_*`…) são do **motor**, não desta pasta, e cada uma já mora anotada
com a medição que a justifica:

- `backend/config.py` — a definição e o porquê, linha a linha;
- `backend/.env.example` — os presets;
- `switch-provider.ps1` — os valores que **têm de andar juntos** (janela do
  provider) e o eixo `-Gate full|fast`. Nunca replique a justificativa no `.env`:
  ele é gitignored e o script não reescreve comentário, então a cópia dessincroniza.

## Conferir antes de subir

```bash
# em backend/, com a venv ativa
python sync_crew_data.py --check   # espelho em dia?
pytest                             # suíte com provider stub, offline

# na raiz do repo
.\switch-provider.ps1              # perfil + gate vigentes
```

O teste que trava o drift entre receita e motor é o `tests/test_runner_stub.py`
(catálogo publicado, gate por modo) — se você mexeu numa receita e ele quebrou, é
o contrato reclamando, não o teste.
