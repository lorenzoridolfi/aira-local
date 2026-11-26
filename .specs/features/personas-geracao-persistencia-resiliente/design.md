# Design — Persistência resiliente na geração de personas

Complementa [`spec.md`](./spec.md). Cobre os quatro componentes e as decisões que a spec
deixou em aberto: o mecanismo real do byte NUL, a forma do sinal cooperativo, o TTL do
marcador e o formato do evento terminal.

---

## 0. Correção de premissa — como o `\x00` realmente chega

A spec (RF-01) mandava sanear **a entrada** de `_parse_json_response()`. **Isso não
funciona.** Medi os dois lados:

```python
json.loads('{"a": "x' + chr(0) + 'y"}')   # → JSONDecodeError: Invalid control character
json.loads('{"a": "x\\u0000y"}')     # → {'a': 'x\x00y'}   ← NUL REAL, JSON válido
```

Um NUL **cru** dentro de um JSON é rejeitado por `json.loads` (strict por padrão) — logo
ele não pode ter atravessado o caminho estruturado. O que atravessa é a **sequência de
escape `\u0000`**, que é JSON perfeitamente legal e que o `json.loads` **decodifica em um
NUL real** na string Python. Foi assim que o byte chegou a `prompt_simulacao`.

Consequência de design: **o saneamento tem de ocorrer DEPOIS do decode**, sobre os valores
Python já parseados. Sanear o texto bruto antes do parse não remove nada, porque no texto
bruto o NUL não existe — existem os 6 caracteres `\u0000`.

A spec foi corrigida neste ponto.

---

## 1. Saneamento de NUL

### 1.1 Helper

Novo em `domain/persona_dados.py` — módulo que já abriga os helpers de texto genéricos
(`strip_diacritics`, `titlecase_ptbr`) e o `safe_json_load` que os mappers consomem, e que
declara "zero import de framework". O `openai_client.py` já importa de `domain/` (`errors`),
então a direção da dependência não muda.

```python
def sem_nul(valor):
    """Remove APENAS \\x00 (recursivo em dict/list/tuple). Postgres recusa NUL em
    qualquer coluna text/varchar; todo o resto passa byte a byte."""
```

- `str` → `valor.replace("\x00", "")`
- `dict` / `list` / `tuple` → recursão preservando o tipo
- qualquer outro tipo → devolvido **sem tocar** (int, float, bool, None, datetime)

### 1.2 Guarda barata (atende RNF-03)

Nenhum dos pontos abaixo copia o payload quando não há NUL. A verificação é um `in` sobre
a string, sem alocação:

| ponto | guarda | ação quando dispara |
|---|---|---|
| `chat()` (`openai_client.py:144`) | `"\x00" in texto` | `sem_nul(texto)` |
| `_parse_json_response()` (`:59`) | `"\\u0000" in texto` (o escape literal, antes do parse) | saneia o **dict devolvido** |
| `_extrair_structured()` (`:191-198`) | `"\\u0000" in (msg.content or "")` | re-valida: `response_model.model_validate(sem_nul(parsed.model_dump()))` |

O caminho `msg.parsed` **é vivo**: `_structured_via_chat` cai em
`client.beta.chat.completions.parse()` quando `_strict_response_format` devolve `None`
(`openai_client.py:187-188`). Não dá para ignorá-lo.

`chat()` é o único ponto onde um NUL **cru** pode aparecer, porque ali o texto não passa por
`json.loads`.

### 1.3 Defesa no destino (RF-02)

Mesma guarda `"\x00" in s`, aplicada às colunas de texto puro que não passam por `_dumps`:

- `persona_to_orm` — `nome`, `grupo`, `prompt_simulacao`
- `grupo_to_orm` — `label`, `description`
- `entrevista_to_orm` — `nome`, `objetivo`, `arquivo_path`
- `PersonaRepo.inserir_respostas` (`repositories.py:715-731`) — `bloco`, `pergunta`, `resposta`

Cobre também o que não vem do LLM (texto colado pelo usuário em `instrucoes`/`label`).

`_dumps` **não** precisa de mudança: `json.dumps` re-escapa o NUL como `\u0000` antes de
gravar, então a coluna `dados` nunca carregou o byte.

---

## 2. Marcador de geração em voo

### 2.1 Port

Em `ports/messaging.py`, ao lado de `JobStore`/`TicketStore`/`EventBus`:

```python
class GeracaoEmVooStore(Protocol):
    """Marcador de que existe geração ativa para um grupo (regra do 409 no delete).

    ⚠️ Contrato: NENHUM método levanta. Falha de infra é engolida com log WARNING —
    `em_voo` devolve False (fail-open, RF-08). Bloquear exclusão por Redis fora do ar
    seria pior que o defeito que se está corrigindo.
    """
    async def marcar(self, grupo_id: str) -> None: ...
    async def liberar(self, grupo_id: str) -> None: ...
    async def em_voo(self, grupo_id: str) -> bool: ...
```

`marcar` é idempotente e serve também de **renovação** — é o mesmo `SET ... EX`.

### 2.2 Adapter

`adapters/messaging/redis_geracao_em_voo.py`, seguindo o padrão já usado em
`grupos_stream_service.py:79`:

```python
_KEY = "personas_geracao_em_voo:{grupo_id}"

class RedisGeracaoEmVooStore:
    def __init__(self, redis_client, *, ttl: int) -> None: ...
    # marcar  → SET key "1" EX ttl
    # liberar → DEL key
    # em_voo  → EXISTS key
```

Cada método envolve a chamada em `try/except Exception` → `logger.warning` → segue. O
`except` amplo é **deliberado** e documentado: é o fail-open do RF-08.

Exportado em `adapters/messaging/__init__.py`; instanciado em `dependencies.py`.

### 2.3 TTL e renovação

Nova setting em `config.py`, bloco `--- SSE ---`, **não** bootstrap:

```python
personas_geracao_em_voo_ttl_seconds: int = 180
```

**Por que 180 s com renovação, e não um TTL longo:** o marcador é renovado a cada evento SSE
emitido pelo agregador. Um lote saudável emite evento de sub-etapa a cada poucos segundos
(com `PERSONAS_CONCURRENCY=5` há sempre worker progredindo), então 180 s tem folga enorme.
Se o processo morrer, o marcador some em ≤180 s — a janela em que o DELETE responderia 409
sem geração nenhuma viva. Um TTL de 15 min sem renovação inverteria o trade-off: sobrevive a
lote lento, mas trava a exclusão por 15 minutos depois de um crash.

### 2.4 Ciclo de vida — e a armadilha do `finally`

Ponto não óbvio: **o `finally` do async generator não roda de forma determinística quando o
cliente desconecta.** `sse.py:_wrap` faz `break` no `_cliente_desconectou` e o `finally` dele
só cancela a task pendente (`_encerrar_pendente`); ele nunca chama `agen.aclose()`. O
generator `gerar_direto_sse` fica suspenso e seus `finally` só rodam quando o CPython o
finaliza por refcount.

Duas medidas, e a segunda é a garantia:

1. **`await agen.aclose()` no `finally` de `_wrap`** (`sse.py:96-97`), depois de
   `_encerrar_pendente`. Torna o fechamento determinístico para todos os streams do serviço.
   Mudança pequena com raio de alcance amplo — vai como task própria, com teste próprio.
2. **O TTL é a garantia real.** Mesmo que (1) falhe ou seja revertido, o marcador expira.
   A liberação explícita é o caminho rápido, não o contrato.

### 2.5 Wiring

`PersonaGenerationService.__init__` passa a receber `em_voo_store: GeracaoEmVooStore`.
`dependencies.py:get_persona_generation_service` o constrói. `GrupoService.__init__` também
o recebe; `get_grupo_service` já monta o `GruposStreamService`, então ganha mais um argumento.

Marcação via context manager assíncrono no próprio serviço, para não repetir `try/finally`
nos dois caminhos que recebem `grupo_id` (`gerar_direto_sse` e `gerar_personas_sse`):

```python
@asynccontextmanager
async def _marcando_em_voo(self, grupo_id: Optional[str]):
    if grupo_id is None:
        yield lambda: None; return
    await self._em_voo.marcar(grupo_id)
    try:
        yield lambda: asyncio.create_task(self._em_voo.marcar(grupo_id))  # renovação
    finally:
        await self._em_voo.liberar(grupo_id)
```

`confirmar_preview_sse` não recebe `grupo_id` e fica de fora.

---

## 3. Cancelamento cooperativo

### 3.1 Sinal

`asyncio.Event` criado por lote em `gerar_direto_sse`, passado a `_worker_persona` como
keyword-only `cancelado: Optional[asyncio.Event] = None`. `Event` e não flag booleana porque
já é a primitiva do runtime, é thread-free (tudo roda no mesmo loop) e permite `.wait()` caso
um dia seja preciso.

Dois pontos de checagem no worker:

- **Entrada** — logo após adquirir o semáforo, **antes da primeira chamada de LLM**
  (`persona_generation.py:100`, antes de `_step("voz")`). Se setado: emite o evento de
  cancelamento da persona, `queue.put(None)` pela `finally` existente, e retorna. **Este é o
  ponto que economiza os 129–150 s por worker.**
- **Persistência** — dentro da UoW do insert (`:259`), antes do `u.personas.inserir`.

### 3.2 Confirmação do grupo

Novo método no `GrupoRepository` (Protocol + impl SQLAlchemy):

```python
async def existe(self, grupo_id: str) -> bool: ...
```

`select(exists().where(GrupoORM.id == grupo_id))` — sem escopo de tenant/dono de propósito:
quem chama é o worker, que já foi autorizado no POST que criou o lote, e `obter()` exige
`user_id`, que não serve aqui.

Ao detectar ausência: `cancelado.set()` e levanta `GrupoRemovidoDuranteGeracao(grupo_id)`
(novo em `domain/errors.py`, subclasse de `DomainError`).

**Isto é check-then-act e a janela continua existindo** — o grupo pode sumir entre o
`existe()` e o `INSERT`. A FK permanece como última linha de defesa; o objetivo do RF-11 é
tornar o caso comum limpo, não eliminar a corrida.

### 3.3 Tratamento no worker

`except GrupoRemovidoDuranteGeracao` **antes** do `except Exception` genérico
(`persona_generation.py:289`), com log próprio e evento SSE `sub_etapa: "cancelada"`.
`GrupoRemovidoDuranteGeracao` **não** entra no `_ERROR_STATUS` de `error_handlers.py`: ela
nunca escapa como resposta HTTP, só vira evento SSE.

---

## 4. Desfecho honesto e não vazamento

### 4.1 Três sites de vazamento, não um

A spec citou um. Auditando o caminho inteiro, são três:

| site | hoje | depois |
|---|---|---|
| `persona_generation.py:300` | `f"⚠️ Erro na persona {nome}: {str(e)[:80]}"` | mensagem fixa em PT-BR, sem `str(e)` |
| `sse.py:24` `_sse_erro` via `_wrap` (`:88`) | `yield _sse_erro(str(e))` — **qualquer** exceção do generator vira texto no browser | mensagem genérica; `str(e)` só no `logger.exception` |
| `error_handlers.py:59` | `{"detail": f"{type(exc).__name__}: {exc}"}` | **mantido** — só trafega `DomainError`, que é mensagem de negócio escrita por nós |

O terceiro fica como está de propósito: é o contrato de erro de domínio do serviço, não vaza
interno, e mexer nele quebraria consumidores.

Texto das mensagens conforme `aira-ux-writing`: sentence case, sem CAPSLOCK, sem nome de
exceção, driver, ORM, provider ou modelo.

### 4.2 Evento terminal

`geracao/progress.py` ganha o parâmetro de falhas e um terminal de cancelamento.

**Falha parcial (RF-14)** — segue `tipo: "concluido"`, ganha `falhas: N`:

```python
# falhas == 0  → "12 personas geradas com sucesso!"           (idêntico a hoje, RNF-01)
# falhas > 0   → "5 de 12 personas geradas. 7 falharam."
```

**Cancelamento (RF-12)** — emite **`tipo: "erro"`**, com discriminador:

```python
{"tipo": "erro", "motivo": "grupo_removido", "quantidade": 5, "total_personas": 12,
 "personas": [...], "mensagem": "O grupo foi excluído durante a geração. 5 personas foram salvas antes disso."}
```

**Por que `tipo: "erro"` e não um `tipo: "cancelado"` novo:** o front de hoje
(`ReviewAttributesView.handleGenerate`) trata `chunk.tipo === 'erro'` — toast de erro, volta
para `attributes`, não navega. Um `tipo` desconhecido cairia no fim-de-laço, que o front
interpreta como **sucesso** (é exatamente o defeito da spec irmã
[`sse-conclusao-falsa-personas`](../sse-conclusao-falsa-personas/spec.md)). Reusar `erro`
entrega o comportamento certo **sem depender de mudança no front**, e o campo `motivo` deixa
a porta aberta para tratamento específico depois.

---

## 5. Fluxo

```mermaid
sequenceDiagram
    participant U as Browser
    participant R as Rotas
    participant G as PersonaGenerationService
    participant W as workers (5 simultâneos)
    participant M as GeracaoEmVooStore (Redis)
    participant DB as Postgres

    U->>R: POST /personas/grupos
    R->>DB: INSERT grupos_persona
    U->>R: GET /gerar-direto/stream?ticket
    R->>G: gerar_direto_sse(grupo_id)
    G->>M: marcar(grupo_id)
    G->>W: 12 tasks (Semaphore=5)
    W->>DB: INSERT persona (p1..p5) ✓
    G-->>U: progresso… (cada evento renova o marcador)

    U->>R: DELETE /personas/grupos/{id}
    R->>M: em_voo(grupo_id)
    M-->>R: True
    R-->>U: 409 GrupoEmGeracao

    Note over W,DB: se o grupo sumir mesmo assim<br/>(fail-open, ou corrida)
    W->>DB: existe(grupo_id)?
    DB-->>W: False
    W->>W: cancelado.set()
    Note over W: workers não iniciados<br/>NÃO chamam o LLM
    G-->>U: {"tipo":"erro","motivo":"grupo_removido"}
    G->>M: liberar(grupo_id)
```

---

## 6. Alternativas rejeitadas

| # | Alternativa | Por que não |
|---|---|---|
| 1 | Sanear o texto bruto antes de `json.loads` | Não remove nada: no texto bruto o NUL não existe, existe o escape `\u0000`. Medido (§0). |
| 2 | Coluna `status` em `grupos_persona` para "gerando" | Exige migration (viola RNF-02), e o estado é efêmero de request — não pertence ao modelo persistido. |
| 3 | Registro em memória do processo (`set[str]` de módulo) | Some com 2 tasks no ECS: um DELETE que caia na instância B não vê a geração da instância A. Hoje é 1 task, mas a trava viraria mentira no primeiro scale-out. |
| 4 | `ON DELETE CASCADE` / FK deferida | Trata o sintoma no banco e piora: as personas já persistidas sumiriam em silêncio, e o desperdício de LLM continuaria. |
| 5 | `tipo: "cancelado"` novo no SSE | O front de hoje o leria como fim-de-stream, que ele trata como sucesso. Reusar `erro` + `motivo` já funciona (§4.2). |
| 6 | Levantar `DependenciaIndisponivel` (503) quando o Redis cai | Transformaria uma falha de infra opcional em falha da exclusão. Fail-open é a decisão D-PERS-01. |
| 7 | Cancelar as tasks com `task.cancel()` em vez de `Event` | `CancelledError` no meio de uma chamada LLM deixa a sessão HTTP e a UoW em estado indefinido — o comentário de `sse.py:_evento_pronto` documenta que já queimaram nessa exata armadilha. |

---

## 7. Riscos

| Risco | Mitigação |
|---|---|
| `agen.aclose()` em `_wrap` afeta **todos** os streams do serviço | Task isolada, teste próprio; se der problema, reverte sozinha — o TTL do marcador não depende dela (§2.4). |
| Re-validação do pydantic quando há `\u0000` pode ser lossy em tipos exóticos | Os schemas são `schemas_v3` (str/int/list/dict simples). A guarda faz o round-trip ocorrer **só** quando há NUL — caso raro, nunca no caminho quente. |
| `personas_geracao_em_voo_ttl_seconds` não chega no secret de dev | Tem default (180). Este serviço usa defaults (`sse_ticket_ttl_seconds: int = 45`); não é o regime fail-loud do `api-ai-squad`. |
| ~~Suíte com ~26 falhas pré-existentes~~ — **medido em T0: 0 failed** | Baseline 330/82/0 (2026-08-20). Gate vira `0 failed`, o mais forte possível. Concern #14 e `TESTING.md` corrigidos. |
| Cobertura de integração (`pg`) não roda local: sem Docker daemon, sem Postgres | Os 82 skips cobrem `tests/integration/` inteiro. Critérios de T3/T4/T6 que dependem de banco só se provam no CI — ou subindo o `docker-compose.yml` do serviço com `PERSONAS_QUALI_TEST_DB`. |
| Working tree disputada por sessão concorrente | Commitar por task, não ao fim de tudo. |

---

## 8. Ordem sugerida

```
1. sem_nul + testes                          (independente)          [P]
2. Saneamento na origem (openai_client)      depende de 1
3. Saneamento no destino (mappers, repos)    depende de 1            [P] com 2
4. GrupoRepository.existe + erro de domínio  (independente)          [P]
5. Port + adapter + config + wiring          (independente)          [P]
6. 409 no DELETE (GrupoService)              depende de 5
7. Marcação/renovação/liberação na geração   depende de 5
8. Event de cancelamento + checagens         depende de 4
9. Evento terminal honesto (progress.py)     depende de 8
10. Mensagens sem stack (worker + sse.py)    depende de 9
11. agen.aclose() em _wrap                   (isolada, opt-in)
```

Blocos 1–3 (defeito A) e 4–11 (defeito B) são independentes e podem virar duas MRs.
Recomendo separar: o defeito A é de baixo risco e pode subir sozinho enquanto o B é revisado.
