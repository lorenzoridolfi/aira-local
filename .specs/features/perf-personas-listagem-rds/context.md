# Context — decisões do usuário (discuss)

Capturado durante a fase Specify (2026-06-18).

## Decisões

- **CTX-01 — Onde a lentidão foi medida:** rodando a app **localmente, conectando ao RDS dev pela VPN**.
  Implicação: RTT alto por round-trip; RC2 (round-trips) e RC1 (payload do blob) são amplificados para
  segundos. Parte é artefato do ambiente dev (no ECS/mesma VPC seria mais rápido), mas as ineficiências
  de código são reais e valem a correção.

- **CTX-02 — Escopo da spec:** **diagnóstico + plano de correção** (com tasks). Implementação só após
  aprovação explícita (regra do projeto: confirmar antes de implementar no tlc-spec-driven).

- **CTX-03 — Medição ao vivo:** **disponível** (VPN + SSO AIRA-DEV `546494700342`, secret `dev/aira/app`).
  → PERF-01 (instrumentação + EXPLAIN ANALYZE + tamanho de blob + RTT) é a primeira task e roda contra o
  RDS dev real antes de qualquer correção.

- **CTX-04 — Escopo estreitado para `GET /personas/grupos`:** o usuário decidiu atuar **somente neste
  endpoint**, mas no **caminho completo do request**. Isso inclui:
  - `db.listar_grupos` → agregação em SQL (`GROUP BY` + `array_agg`) — GRP-02
  - `auth_dependency` → cache `sub→user_id` — GRP-03 (código compartilhado; ciente)
  - `database.py` → tuning de `pool_pre_ping`/keepalives — GRP-04 (compartilhado; ciente)
  Implicação aceita: auth/engine são compartilhados; mudanças beneficiam outros endpoints e não podem
  regredir o comportamento deles. `GET /personas/` (over-fetch do blob `dados`) fica **fora** desta spec.

## Decisões resolvidas (2026-06-18)
- **CTX-05 — Cache (GRP-03):** usar **`cachetools.TTLCache`** (decisão do usuário). Não está no
  `requirements.txt` nem instalado → T3 adiciona `cachetools>=5.3.0`.
- **CTX-06 — Índice `(user_id, grupo)` (GRP-05):** **não criar agora — adiar** (default). Não ataca a
  causa dos 5s (round-trips), tem custo de escrita + migration em RDS compartilhado, e já há índice em
  `user_id`. Reverter só se T1 mostrar Sort/Seq Scan >25% do tempo OU usuário com milhares de personas.
