# Performance do endpoint `GET /personas/grupos` (api-personas-sinteticas-quali → RDS dev)

> Status: **Spec aguardando aprovação** (não iniciar Execute sem OK do usuário).
> App: `apps/api-personas-sinteticas-quali` (FastAPI + SQLAlchemy/Alembic, RDS Postgres `airadb`, schema `personas`).
> **Escopo desta spec: somente `GET /personas/grupos`** (decisão do usuário), atacando o caminho
> completo do request. Medição ao vivo disponível (VPN + SSO AIRA-DEV).

## Problem Statement

`GET /personas/grupos` (`routes/personas.py:51` → `db.listar_grupos` em `db.py:350`) leva **> 5 segundos**
retornando **poucos itens (3–4 grupos)**. Latência alta com resultado pequeno = **overhead fixo por
request**, não problema de volume.

A lentidão foi observada **rodando a app localmente, conectando ao RDS dev pela VPN** (RTT alto por
round-trip). Isso amplifica qualquer round-trip extra ou agregação custosa. Parte é artefato do dev
(no ECS, mesma VPC, o RTT é ~1 ms), mas as ineficiências de código abaixo são reais e degradam também
o deployado, em menor escala.

> **Nota de escopo:** o usuário optou por melhorar **o caminho completo do request `/grupos`**. Como o
> próprio `listar_grupos` já é uma query enxuta (sem blob), parte da correção mexe em **código
> compartilhado** (resolução de auth e configuração do engine) que esse endpoint paga. Esses ajustes
> **beneficiam também** os demais endpoints de banco, e **não podem regredir** o comportamento deles.
> O endpoint irmão `GET /personas/` (over-fetch de blob `dados`) fica **fora desta spec**.

## Goals

- [ ] Confirmar, com medição, a divisão dos 5s do `/grupos` entre auth / query / rede
- [ ] Mover a agregação de grupos do Python para o SQL em `listar_grupos`
- [ ] Eliminar o round-trip de auth por request (cache `sub→user_id`)
- [ ] Reduzir/ajustar os round-trips de verificação de conexão (`pool_pre_ping`) sob alto RTT
- [ ] `/personas/grupos` respondendo rápido, com contrato de resposta **inalterado**

## Non-Goals / Out of Scope

| Item | Motivo |
|------|--------|
| `GET /personas/` (over-fetch do blob `dados`) | Fora do escopo escolhido; é outra spec |
| Endpoints SSE de geração (`/gerar*`, `/confirmar-preview`) | Não relatados; não seguram o pool |
| Mudança de infra de rede (VPN/peering/VPC) | Fora do escopo de código |
| Paginação / mudança de contrato do `/grupos` | Resposta deve continuar idêntica |
| Migração de `dados` TEXT→`jsonb` | Não necessário para `/grupos` |

---

## Root Cause Analysis (caminho do `/personas/grupos`)

`GET /personas/grupos` (`routes/personas.py:51-53`) executa, **em sequência**:

1. **Dependency de auth** — `get_current_user_id` (`auth_dependency.py:21`) → `db.get_user_by_sub(sub)`
   (1 sessão / round-trip; `upsert_user` se não existir). **Sessão separada**, antes da query.
2. **Query de grupos** — `db.listar_grupos` (`db.py:350`):

```python
rows = session.execute(
    select(Persona.grupo, Persona.id, Persona.criado_em)   # 1 linha por PERSONA
    .where(Persona.user_id == user_id)
    .where(Persona.grupo.isnot(None)).where(Persona.grupo != "")
    .order_by(Persona.grupo)
).all()
grupos = {}
for grupo, persona_id, criado_em in rows:                  # agregação em Python
    g = grupos.setdefault(grupo, {...})
    g["persona_ids"].append(persona_id); g["sample_count"] += 1
    if criado_em and (g["generated_at"] is None or criado_em > g["generated_at"]):
        g["generated_at"] = criado_em
return list(grupos.values())
```

**Engine** (`database.py:16`): `pool_pre_ping=True` (um `SELECT 1` por checkout), sem `connect_args`/
keepalives, sem `pool_recycle`, sem `statement_timeout`.

### Causas-raiz

| ID | Causa | Evidência | Severidade |
|----|-------|-----------|------------|
| **RC-A** | **Round-trip de auth por request.** `get_user_by_sub` roda numa sessão separada antes da query; com `pool_pre_ping`, cada checkout soma um `SELECT 1`. Sobre VPN, esses round-trips serializados dominam os 5s. O `sub→user_id` é estável e cacheável. | `auth_dependency.py:21-35`, `database.py:16` | **Alta** |
| **RC-B** | **Agregação no Python sobre 1 linha/persona.** `listar_grupos` busca todas as personas-com-grupo do usuário (1 linha cada) e agrega em Python para 3–4 grupos. Transfere N linhas para produzir poucas; pode ser feito no banco com `GROUP BY`. Custo cresce com nº de personas, não de grupos. | `db.py:356-379` | Média |
| **RC-C** | **`pool_pre_ping` adiciona round-trip por checkout.** Útil contra conexões mortas, mas em alto RTT cada `SELECT 1` extra pesa; pode ser substituído por `pool_recycle` + keepalives. | `database.py:16` | Média |
| RC-D | Índice de ordenação `(user_id, grupo)` ausente — irrelevante com poucas linhas, só escala. | `db.py:361` | Baixa |

> **Conclusão:** como `listar_grupos` já é enxuto, o grosso dos 5s vem de **RC-A/RC-C (round-trips de
> auth + ping amplificados pela VPN)**. RC-B é a melhoria intrínseca do método. A medição (GRP-01)
> confirma a divisão antes/depois.

---

## Requirements (rastreáveis)

### GRP-01 — Medir o `/grupos` antes e depois
**User Story:** Como mantenedor, quero medir o `/personas/grupos` contra o RDS dev para saber quanto dos
5s é auth, query e rede, e comprovar o ganho.

**Acceptance Criteria:**
1. WHEN um request chega a `/personas/grupos` THEN o sistema SHALL logar (atrás de flag de debug) o tempo de: resolução de auth, query de grupos.
2. WHEN a medição rodar com VPN THEN SHALL coletar RTT base ao RDS, `EXPLAIN ANALYZE` da query de grupos e `COUNT` de personas-com-grupo do usuário de teste.
3. WHEN concluída THEN os números SHALL ser registrados na seção *Resultado da Medição* (antes e depois das correções).
4. A instrumentação SHALL ficar atrás de flag (sem poluir logs em prod).

### GRP-02 — Agregação de grupos no SQL
**User Story:** Como usuário, quero que a lista de grupos carregue rápido, com o banco devolvendo já agregado.

**Acceptance Criteria:**
1. WHEN `/personas/grupos` é chamado THEN `listar_grupos` SHALL usar `GROUP BY grupo` com `array_agg(id)`, `count(*)` e `max(criado_em)`, retornando **1 linha por grupo**.
2. WHEN a query retornar THEN a resposta SHALL ser **idêntica** ao contrato atual (`id`, `label`, `description`, `persona_ids`, `sample_count`, `generated_at`).
3. `max(criado_em)` sobre `criado_em` (ISO-8601 em `String(50)`) SHALL preservar a semântica atual (comparação lexicográfica = cronológica, igual ao código atual).

### GRP-03 — Cache `sub→user_id` no auth (eliminar round-trip)
**User Story:** Como mantenedor, quero que requests autenticados não façam um round-trip ao banco só para
resolver o `user_id`.

**Acceptance Criteria:**
1. WHEN um `sub` já resolvido chega de novo dentro do TTL THEN `get_current_user_id` SHALL retornar o `user_id` **sem** consultar o banco.
2. WHEN o `sub` não está no cache THEN SHALL consultar/`upsert` como hoje e popular o cache.
3. O cache SHALL usar **`cachetools.TTLCache`** guardando **apenas** o mapeamento `sub→id` (nada sensível), TTL curto (ex.: 5 min) e `maxsize` limitado (ex.: 10k).
4. `cachetools` SHALL ser adicionado ao `requirements.txt` (hoje ausente; ex.: `cachetools>=5.3.0`).
5. A mudança SHALL valer para todos os endpoints (compartilhado) **sem** regressão de 401/erro.

### GRP-04 — Ajuste do engine sob alto RTT
**User Story:** Como mantenedor, quero menos round-trips de verificação e conexões que falham rápido em vez de pendurar.

**Acceptance Criteria:**
1. WHEN o engine for criado THEN SHALL ter `connect_args` com keepalives TCP e `connect_timeout`.
2. WHEN `pool_pre_ping` for reavaliado THEN SHALL ser mantido OU substituído por `pool_recycle`+keepalives, com justificativa baseada na medição (GRP-01) — sem reintroduzir erros de conexão obsoleta.
3. WHEN definido THEN um `statement_timeout` razoável SHALL evitar requests pendurados, **sem** cortar os caminhos de geração SSE.
4. As mudanças SHALL ser seguras no deployado (ECS/mesma VPC), sem regressão.

### GRP-05 — (Escala, condicional) Índice `(user_id, grupo)`
> **Decisão (2026-06-18): NÃO criar agora — default = adiar.** O índice não ataca a causa dos 5s
> (round-trips RC-A/RC-C), há custo de escrita + migration num RDS compartilhado, e já existe índice em
> `user_id`. Só reverter com base na medição (T1), pelos critérios abaixo.

1. IF o `EXPLAIN ANALYZE` (GRP-01) mostrar um nó **Sort** ou **Seq Scan** consumindo **>25%** do tempo da query, OR um usuário real atingir **milhares de personas**, THEN adicionar índice composto `(user_id, grupo)` via **migration Alembic versionada**.
2. ELSE marcar como adiada em STATE.md (não implementar à toa).

---

## Design (decisões)

### GRP-02 — `listar_grupos` com agregação SQL
```python
from sqlalchemy import func
rows = session.execute(
    select(
        Persona.grupo,
        func.array_agg(Persona.id).label("persona_ids"),
        func.count().label("sample_count"),
        func.max(Persona.criado_em).label("generated_at"),
    )
    .where(Persona.user_id == user_id)
    .where(Persona.grupo.isnot(None)).where(Persona.grupo != "")
    .group_by(Persona.grupo).order_by(Persona.grupo)
).all()
return [
    {"id": g, "label": g, "description": "", "persona_ids": list(ids),
     "sample_count": n, "generated_at": gen}
    for g, ids, n, gen in rows
]
```
- `array_agg(id)` → lista Python; ordem dentro do grupo não é garantida hoje, então não há regressão de contrato. (Se ordem importar depois, `array_agg(id ORDER BY criado_em DESC)`.)
- Específico do Postgres — OK (backend é Postgres, `config.py:75`).

### GRP-03 — cache de auth
- Cache em processo `sub→(id, expires_at)` com TTL. Confirmar dependência (`cachetools.TTLCache`) ou implementar TTL manual com `dict` — **verificar `requirements.txt`** antes de adotar lib nova.
- Só `id` em cache; `upsert_user` permanece no primeiro acesso.

### GRP-04 — engine
- `connect_args={"connect_timeout": N, "keepalives": 1, "keepalives_idle": ..., "keepalives_interval": ...}` (psycopg) e `options="-c statement_timeout=<ms>"`; `pool_recycle=<s>`. Valores definidos após o baseline do GRP-01.

### Contrato
Resposta de `/personas/grupos` inalterada (GRP-02.2).

---

## Risks & Mitigations

| Risco | Mitigação |
|-------|-----------|
| Mexer no auth/engine afeta outros endpoints | Mudança é aditiva e conservadora; teste de não-regressão de auth; medir antes/depois |
| Cache servir `user_id` velho após troca de usuário | TTL curto; chave por `sub` estável; só guarda id |
| Remover `pool_pre_ping` reintroduzir "server closed connection" na VPN | Trocar por `pool_recycle`+keepalives e validar na medição antes de remover o ping |
| `statement_timeout` cortar geração SSE | Aplicar timeout só nas sessões de leitura curtas, não no caminho de geração |
| `array_agg`/`max` divergir do resultado atual | Teste comparando saída nova vs atual para o mesmo dataset |
| Alteração de schema "sumir" no banco dev | Índice (GRP-05) só via **migration Alembic versionada** |

## Measurement (alvo)
- Baseline (GRP-01) → atribuição dos 5s. Pós-correção: parte de código em sub-segundo; resíduo de RTT da VPN é aceitável e some no ECS.

## Resultado da Medição

**T1 executada em 2026-06-18 contra o RDS dev (`airadb`), app local via VPN.**

| Métrica | Valor |
|---|---|
| RTT por round-trip (`SELECT 1`, best de 10) | **~145 ms** |
| `connect()` nova conexão (TLS + auth) | **~1107 ms** |
| Execução da query de grupos (`EXPLAIN ANALYZE`) | **0,08 ms** (atual) / **0,10 ms** (agregada) |
| Wall-clock query atual vs agregada (best de 5) | 150,0 vs 149,7 ms (≈ puro RTT) |
| Auth lookup `get_user_by_sub` (best de 10) | ~150 ms (≈ puro RTT) |
| `server_version` | PostgreSQL 18.4 |
| Total personas / com grupo | **33 / 33** (usuário top: 25 personas, 9 grupos) |
| Plano da query | **Seq Scan** (tabela trivial; índice `user_id` nem é usado) |

**Atribuição dos 5s: ~100% rede (round-trips + reconexão TLS), ~0% query/CPU.**
- A query roda em **0,1 ms**; todo o wall-clock é o RTT de ~145 ms.
- Cada `get_session()` faz `pre_ping` (1 RT) + query (1 RT) + **`commit` mesmo em leitura** (1 RT) = **3 RT/sessão** (`database.py:24`).
- O request `/grupos` usa **2 sessões** (auth `get_user_by_sub` + `listar_grupos`) = **~6 RT ≈ 870 ms aquecido**.
- O pico de 5s vem de **reconexões de ~1,1 s** quando o pool tem conexão derrubada por ociosidade na VPN (sem keepalives/`pool_recycle`).

**Implicações para o plano:**
- **T3 (cache auth) + T4 (engine/keepalives) são os ganhos reais.** Alvo pós-fix: cache-hit elimina a sessão de auth (−3 RT) e o engine evita reconexões → **~1 RT (~145 ms)** no caminho quente, contra ~6 RT hoje.
- **T2 (agregação SQL): não move performance hoje** (0,1 ms → 0,1 ms, 33 linhas). Mantido como limpeza/escala (devolve 9 linhas vs 25), não como otimização de latência.
- **GRP-05 (índice): confirmado desnecessário** — 33 linhas, Seq Scan; critério de >25% não atingido. **Adiado.**
- **Achado novo:** `get_session()` faz `commit` em leituras → 1 RT extra por sessão. Reduzir sessões (T3) e/ou evitar commit em leitura (T4) corta RTs adicionais.

### Medição "depois" (mesmo RDS, via VPN, exercitando o código real)
Caminho do request `/personas/grupos` (auth + `listar_grupos`), best de 7, usuário com 9 grupos:

| Cenário | Tempo | Round-trips |
|---|---|---|
| **ANTIGO** — 2 sessões (auth lookup + listar_grupos) | **1207 ms** | ~8 RT |
| **NOVO** — cache-hit no auth + 1 sessão (listar_grupos) | **606 ms** | ~3-4 RT |
| **Redução** | **−50%** | — |

- O **cache de auth (T3)** elimina uma sessão inteira por request quente (~600 ms a menos).
- Os **keepalives + pool_recycle (T4)** removem o pico de reconexão TLS de ~1,1 s (a cauda que levava a 5 s) — não aparece no loop quente acima, mas é o `connect()` de 1107 ms medido no baseline.
- **T2 (agregação SQL)** não altera o tempo (esperado: query era 0,1 ms); fica como limpeza/escala.

### Otimização adicional registrada (fora desta entrega)
Os 606 ms restantes são 1 sessão = `pre_ping` (1 RT) + query (1 RT) + **`commit` em leitura** (1 RT).
Um caminho de sessão read-only (sem commit) e/ou abrir mão do `pre_ping` cairia para ~1 RT (~200 ms),
mas mexe no `get_session()` compartilhado — proposto como follow-up, não incluído aqui.

## Traceability
| Req | Causa | Design | Task |
|-----|-------|--------|------|
| GRP-01 | RC-A/B/C | instrumentação | T1 |
| GRP-02 | RC-B | agregação SQL | T2 |
| GRP-03 | RC-A | cache auth | T3 |
| GRP-04 | RC-A/RC-C | engine | T4 |
| GRP-05 | RC-D | índice (condicional) | T5 |
