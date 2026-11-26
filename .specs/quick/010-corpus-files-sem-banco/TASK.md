# 010 — `CREW_CORPUS_SOURCE=files` não toca o banco

**Pedido:** _"quando a flag de leitura do crew-data for files DEVE buscar os dados SOMENTE
da pasta. NÃO DEVE BUSCAR DO BANCO DE DADOS."_
**Data:** 2026-07-31 · **Escopo:** Quick (2 módulos + 1 teste novo + doc)

---

## O que estava errado

A flag já mandava **as leituras de corpus** para o disco — isso funcionava. Mas as duas
rotas de biblioteca compõem o corpus com campos de apresentação da vitrine
(`crew.experts` / `crew.squads`), e essa parte ia ao banco **em qualquer modo**:

| Módulo | Leitura de banco em modo `files` |
|---|---|
| `catalog_profiles.list_profiles` | `store_catalog.list_experts()` |
| `catalog_squads._vitrine` | `store_catalog.list_squads("all")` + `get_expert("facilitador")` |

Havia um `try/except (OperationalError, InterfaceError)` que degradava **se o banco caísse** —
uma concessão, não uma decisão. O defeito dela: só se revelava quando o banco estava fora.
Com o banco no ar, `files` exigia Postgres e pagava o round-trip.

## O que mudou

Guarda explícita por flag, antes de qualquer chamada:

```python
if config.CORPUS_SOURCE == "files":
    return {}, None          # a vitrine não é consultada — nem para tentar
```

O `try/except` saiu junto: em `db`, corpus e vitrine moram no mesmo banco, então falha de
conexão propaga e vira 503 no `routes._guard`, como nas demais rotas de catálogo.

## Preço, explícito

Em `files` a resposta perde o que **só existe na vitrine** — nada disso vem do corpus:

| Campo | Em `files` |
|---|---|
| `category`, `keywords`, `knowledgeIds` (squad) | ausentes |
| `traits`, `group`, `avatarUrl` (perfil) | ausentes |
| `role` (perfil) | cai no rótulo do arquétipo — nunca vazio, o front monta prosa com ele |
| `avatarUrl` do orquestrador | DiceBear determinístico por slug |

## Ganho medido

| Rota | `db` (RDS remoto) | `files` |
|---|---|---|
| `/squad/catalog/library-squads` | ~12.600ms | **~110ms** |
| `/squad/catalog/profiles` | ~4.600ms | **~80ms** |

A rota faz 10 idas ao banco e cada uma custa ~1,2s de round-trip. Isso **não** conserta o
modo `db`, que segue com o N+1 (DD-8 da spec `library-squads-do-corpus`) — só tira o banco
do caminho de quem declarou não querer banco.

## Como está provado

`tests/test_corpus_files_sem_banco.py` — espelho de `test_pg_corpus_runtime.py`, que prova o
inverso (modo `db` não lê arquivo). Espiona `db.read`/`db.write` e afirma zero acessos nas
duas rotas, lendo o corpus real do disco.

Três cuidados que o teste toma:

1. **Teste-controle em `db`** exigindo que o acesso aconteça. Sem ele, "zero acessos"
   poderia significar espião mal instalado, e a prova de ausência viraria prova de nada.
2. **O espião registra, não bloqueia.** Bloquear trocaria a evidência (lista vazia) por uma
   exceção, que qualquer `except` no meio do caminho poderia engolir.
3. **Os dublês dos testes reescritos LEVANTAM se chamados.** A versão anterior derrubava a
   conexão e verificava que a rota sobrevivia — o que passava igual com o serviço tentando o
   banco a cada request.

Verificado por mutação: remover a guarda derruba 2 testes.

## Consequência de contrato registrada

`test_mesma_resposta_nas_duas_origens_do_corpus` afirmava que a flag **só troca a origem** e
o payload é idêntico. Isso deixou de ser verdade: agora ela também decide se os campos de
vitrine existem. O teste passou a comparar **a parte que vem do corpus** e a afirmar
explicitamente a diferença esperada — comparar o payload cru falharia por uma decisão, não
por um defeito, e o que ele existe para pegar é adaptador divergente.

## Fora de escopo

`triage_catalog.build_catalog` continua lendo `crew.squads` em qualquer modo. Ali o banco não
responde "o que é o corpus" e sim "quais times o hub publica" (`status=live`, ordem da
vitrine) — informação que não existe no `crew_data/`. Tirá-la não faria a triagem ler a mesma
coisa de outro lugar; faria o serviço perder a noção de time publicado. É mudança de produto.

## Gate

`.venv/bin/pytest -q` → **mesmas 22** falhas ambientais do baseline (diff de IDs vazio),
748 passados (+6).
