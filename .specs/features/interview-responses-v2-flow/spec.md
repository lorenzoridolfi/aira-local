# Fluxo do Gerador de Entrevistas v2 (`generate_interview_responses_v2.py`)

> **Natureza desta spec**: documentação de um fluxo **já existente**, não uma feature a construir.
> Público-alvo: quem **opera/usa** o script. Foco em **uso e operação** (CLI, entradas, etapas,
> artefatos). Os detalhes internos profundos (engenharia de prompt campo a campo, internals de
> structured output) ficam fora de escopo — ver seção [Out of Scope](#out-of-scope).

## Visão Geral

`generate_interview_responses_v2.py` é um **script CLI autocontido** (não importa nenhum módulo do
projeto; lê credenciais do `.env`) que **simula uma entrevista qualitativa** para personas
sintéticas. Para cada persona selecionada, ele faz **uma única chamada ao LLM** passando todas as
perguntas e recebe de volta as respostas estruturadas em JSON, salvando um arquivo por persona.

Localização: `apps/api-personas-sinteticas-quali/metodologia_testes/generate_interview_responses_v2.py`

```
personas.json  ─┐
                ├─▶  generate_interview_responses_v2.py  ─▶  respostas_{ts}_{Nome}.json (1 por persona)
perguntas.json ─┘            (1 chamada LLM/persona)
```

### Relação com o restante da metodologia

O arquivo de personas consumido aqui é **produzido pela etapa anterior** do pipeline de metodologia
(`generate_persona_flow*.py`). Este script é o **passo de coleta de respostas**: pega personas
prontas + um roteiro de perguntas e gera os "depoimentos" de cada persona.

### O que muda da v1 para a v2 (por que existe a v2)

| Aspecto | v1 (`generate_interview_responses.py`) | v2 (`_v2`) |
|---|---|---|
| **Fonte dos dados da persona** | Campos achatados de `resumo_persona` (`identity`, `resumo_narrativo`, etc.) via templates fixos | **Dados completos da persona** serializados como blocos JSON (7 grupos), lidos direto dos schemas (`perfil`, `timeline`, `personalidade`, `axiomas`, `conhecimento`, `ancoras`, `hierarquia_midia`, `perfil_voz`) |
| **Manutenção do prompt** | Template com placeholders fixos — muda se o schema mudar | Serializa seções inteiras como JSON — **resiliente a mudanças de schema** |
| **Interrupção** | `time.sleep` simples; sem tratamento de sinal | **Interrupção graciosa** via `SIGINT`/`SIGTERM` (`_STOP_REQUESTED`): termina a chamada em andamento e encerra com segurança |

> Resultado prático: a v2 entrega prompts mais ricos (persona inteira, não só o resumo) e é segura
> para `Ctrl+C` no meio de uma rodada longa.

---

## Pré-requisitos

**Dependências Python**: `pydantic`, `openai` (e opcionalmente `python-dotenv`).

**Variáveis de ambiente** (`.env` no diretório do script ou no diretório pai):

| Variável | Uso | Default |
|---|---|---|
| `LLM_PROVIDER` | provider padrão (`openai` ou `azure`) | `openai` |
| `LLM_MODEL` | modelo padrão | `gpt-4o` |
| `LLM_TIMEOUT` | timeout por chamada (s) | `210` |
| `LLM_RETRIES` | nº de tentativas por chamada | `2` |
| `OPENAI_API_KEY` | obrigatória se provider = `openai` | — |
| `AZURE_OPENAI_API_KEY` | obrigatória se provider = `azure` | — |
| `AZURE_OPENAI_ENDPOINT` | obrigatória se provider = `azure` (normalizado para a raiz, sem `/openai`) | — |
| `AZURE_OPENAI_API_VERSION` | versão da API Azure | `2024-10-21` |

> O `.env` é carregado com `override=False` — ou seja, variáveis já presentes no ambiente **têm
> precedência** sobre o arquivo. Argumentos de CLI têm precedência sobre tudo.

---

## Entradas

### Argumentos de CLI

| Flag | Curto | Obrigatório | Descrição |
|---|---|---|---|
| `--personas-file` | `-f` | **sim** | Arquivo JSON de personas |
| `--perguntas-file` | `-q` | **sim** | Arquivo JSON com as perguntas em blocos |
| `--persona-id` | `-i` | não | Processa **apenas** a persona com este `id` |
| `--persona-index` | `-n` | não | Processa **apenas** a persona neste índice (0-based) |
| `--provider` | `-p` | não | `openai` ou `azure` (default: env) |
| `--model` | `-m` | não | Modelo (default: env) |
| `--timeout` | — | não | Timeout por chamada, em segundos (deve ser > 0) |
| `--retries` | — | não | Tentativas por chamada (deve ser > 0) |
| `--sem-salvar` | — | não | Não grava os JSONs de saída em disco |

**Validações na entrada**: `--persona-id` e `--persona-index` são **mutuamente exclusivos**;
`--timeout` e `--retries` devem ser maiores que zero. Sem `-i` nem `-n`, **todas** as personas do
arquivo são processadas.

### Formato do arquivo de personas (`--personas-file`)

Aceita **dois formatos** (detecção automática):

```jsonc
// Formato novo
{ "grupo": "Nome do grupo", "personas": [ { "id": "...", "nome": "...", ... } ] }

// Formato legado
[ { "id": "...", "nome": "...", ... }, ... ]
```

Cada persona usa estes campos para montar o prompt (ausentes viram `"N/A"`):
`perfil.demografia` (system prompt) + `timeline`, `personalidade`, `axiomas`, `motivacao_jtbd`,
`conhecimento`, `mapa_ignorancia`, `hierarquia_midia`, `ancoras`, `perfil_voz` (user prompt).

### Formato do arquivo de perguntas (`--perguntas-file`)

Validado pelo schema `PerguntasInput`:

```json
{
  "blocos": [
    { "titulo_bloco": "Rotina",  "perguntas": ["Pergunta 1", "Pergunta 2"] },
    { "titulo_bloco": "Consumo", "perguntas": ["Pergunta 3"] }
  ]
}
```

---

## O Pipeline (etapas de execução)

```mermaid
flowchart TD
    A[CLI: parse + valida args] --> B[Instala signal handlers<br/>SIGINT / SIGTERM]
    B --> C[Carrega personas-file<br/>detecta formato novo/legado]
    C --> D{Filtro de persona}
    D -->|--persona-id| E[1 persona por id]
    D -->|--persona-index| F[1 persona por índice]
    D -->|nenhum| G[todas as personas]
    E --> H[Carrega + valida perguntas-file]
    F --> H
    G --> H
    H --> I[Cria cliente LLM<br/>OpenAI ou AzureOpenAI]
    I --> J[Timestamp único da rodada]
    J --> K{Para cada persona}
    K -->|stop solicitado?| Z[Encerra com segurança]
    K --> L[_build_prompts:<br/>system demografia + user 7 grupos]
    L --> M[_llm_call_structured<br/>1 chamada, schema ListaDeBlocos]
    M -->|sucesso| N[Monta resultado + respostas]
    M -->|falha na persona| O[Loga erro, continua próxima]
    N --> P{--sem-salvar?}
    P -->|não| Q[Grava respostas_ts_Nome.json]
    P -->|sim| R[Mantém só em memória]
    Q --> K
    R --> K
    K -->|fim| S[Resumo: N personas processadas]
```

Resumindo as etapas:

1. **Parse/validação da CLI** e instalação dos handlers de interrupção.
2. **Carregar personas** (suporta formato novo `{grupo, personas}` e legado `[...]`).
3. **Filtrar** a(s) persona(s) conforme `--persona-id` / `--persona-index` / todas.
4. **Carregar e validar perguntas** (`PerguntasInput`); imprime contagem de blocos/perguntas.
5. **Criar o cliente LLM** (OpenAI ou AzureOpenAI) a partir do `.env`.
6. **Definir um timestamp único** para a rodada (compartilhado por todos os arquivos de saída).
7. **Para cada persona**: montar prompts → 1 chamada LLM com structured output → montar resultado → salvar (a menos que `--sem-salvar`).
8. **Resumo final** com a contagem de personas processadas com sucesso.

---

## Saídas

### Artefato por persona

Quando `--sem-salvar` **não** é usado, grava **um JSON por persona** no **mesmo diretório do
`--personas-file`**, com o nome:

```
respostas_{YYYYMMDD_HHMMSS}_{NomeDaPersonaSemEspaços}.json
```

> O timestamp é **único por rodada** (definido uma vez no início), então todos os arquivos de uma
> mesma execução compartilham o mesmo carimbo.

Estrutura do arquivo:

```json
{
  "persona_id": "447438D47B6AMZ",
  "persona_nome": "Marina Teixeira",
  "grupo": "Nome do grupo (da persona ou da raiz do arquivo)",
  "gerado_em": "2026-06-10T14:30:00.000000",
  "respostas": {
    "blocos": [
      {
        "titulo_bloco": "Rotina",
        "itens": [
          { "pergunta": "Como é seu dia?", "resposta": "Olha, então..." }
        ]
      }
    ]
  }
}
```

A função `executar()` também **retorna a lista de resultados em memória**, útil se o script for
chamado programaticamente (não só via CLI).

---

## Comportamentos operacionais

| Comportamento | Como funciona |
|---|---|
| **1 chamada por persona** | Todas as perguntas vão em uma única chamada; resposta validada contra `ListaDeBlocos`. `temperature=0.8`. |
| **Roteamento por modelo** | `gpt-5+` usa a **Responses API** (sem `temperature`, `effort=low`, `verbosity=low`); demais modelos usam `chat.completions.parse`. Detecção automática pelo nome do modelo. |
| **Fallback de parsing** | Se o structured output retornar vazio/erro, cai para chamada em `json_mode` + parse manual + `model_validate`. |
| **Retries** | Cada chamada tenta `--retries` vezes (default 2), com espera de 2s entre tentativas. |
| **Interrupção graciosa** | `Ctrl+C` (`SIGINT`) ou `SIGTERM` marca parada: a chamada em andamento **termina**, e o loop **não inicia** uma nova persona. |
| **Isolamento de falhas** | Erro em uma persona é **logado e ignorado** — as demais continuam. Só `InterruptedError` aborta o loop. |

---

## Exemplos de uso

```bash
# Todas as personas, provider/modelo do .env
python generate_interview_responses_v2.py \
    --personas-file personas_20260526_103407.json \
    --perguntas-file perguntas_RB_REDUX.json

# Uma persona específica por índice (0-based), no Azure com gpt-4o
python generate_interview_responses_v2.py \
    -f personas_20260526_103407.json \
    -q perguntas_GC.json \
    --persona-index 0 \
    --provider azure --model gpt-4o

# Uma persona por id, sem gravar em disco (só valida/inspeciona)
python generate_interview_responses_v2.py \
    -f personas_20260526_103407.json \
    -q perguntas_GC.json \
    --persona-id 447438D47B6AMZ \
    --sem-salvar
```

---

## Casos de borda (operação)

- **Persona/índice inexistente** → erro explícito (id não encontrado, ou índice fora do intervalo informando o total).
- **`--persona-id` + `--persona-index` juntos** → a CLI rejeita com erro.
- **Formato de personas não reconhecido** (nem objeto com `personas`, nem lista) → `ValueError`.
- **Campos da persona ausentes** → o prompt usa `"N/A"` para a seção faltante (não quebra).
- **Falha em todas as personas** → o script ainda imprime o resumo (com contagem de sucessos, possivelmente 0).
- **Interrupção no meio** → as personas já salvas permanecem; a rodada encerra sem iniciar a próxima.

---

## Out of Scope

| Tema | Motivo |
|---|---|
| Engenharia de prompt detalhada (conteúdo das `REGRAS INQUEBRÁVEIS`, mapeamento campo a campo dos 7 grupos) | Esta spec é nível **fluxo/operação**; o detalhe de prompt é manutenção do código |
| Internals da Responses API vs Chat Completions parse | Idem — nível de manutenção |
| Como as personas são geradas (`generate_persona_flow*.py`) | Etapa anterior do pipeline; escopo próprio |
| Paralelização das chamadas | Coberto pela feature `parallel-interview-personas` (atualmente em `apps/api-personas-sinteticas-quali/.specs/features/`) |

---

## Referências

- Script: `apps/api-personas-sinteticas-quali/metodologia_testes/generate_interview_responses_v2.py`
- Schemas de saída: `ListaDeBlocos` → `Bloco` → `PerguntaResposta`
- Schema de entrada de perguntas: `PerguntasInput` → `BlocoPerguntas`
- Versão anterior: `apps/api-personas-sinteticas-quali/metodologia_testes/generate_interview_responses.py` (v1)
