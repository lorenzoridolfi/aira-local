# Tarefas — `codebuild-subnet-esgotada`

Duas frentes independentes. A **infra** (T3–T5) desbloqueia o deploy; o **repo**
(T1–T2) entrega o instrumento e o pedido. Só T1 e T2 estão sob nosso controle
direto — a role SSO é read-only (ver spec, "Quem pode consertar").

---

## T1 — Script de folga de endereços das subnets de CI  ✅ FEITA

- **O quê:** `scripts/dev/ci-subnet-headroom.mjs` mede
  `AvailableIpAddressCount` das subnets efetivamente configuradas nos projetos
  CodeBuild — lidas de `batch-get-projects`, não fixas no código — e reprova quando
  a soma por pool fica abaixo do mínimo.
- **Onde:** `scripts/dev/ci-subnet-headroom.mjs`; entrada `ci:subnet-check` no
  `package.json` da raiz.
- **Reutiliza:** o formato de saída e o `process.exit` de
  `scripts/dev/rag-pipeline-health-check.mjs`; o padrão de alvo por flag de
  `scripts/dev/sonar-buildspec-check.mjs` (`--target=`).
- **Depende de:** nada.
- **Pronto quando:**
  - Roda hoje contra AIRA-DEV e **reprova**, nomeando `private3-1c` com 0 livres —
    o estado atual real, não um caso construído.
  - Agrupa por pool: os 6 projetos de aplicação e os 8 `AIRA-*` com VPC são medidos
    separadamente, porque hoje usam subnets diferentes.
  - Mínimo **derivado** do nº de projetos do pool (6 e 8 hoje), não fixo em constante,
    e sobreponível por `--minimo=`. Espelha A3/A4.
  - Sai 0 e imprime a folga por subnet quando os mínimos são satisfeitos.
  - Sem credencial ou sem permissão: falha alto com a causa, nunca "0 livres".
- **Testes:** unitário sobre a função de decisão (folga × mínimo → veredito),
  com as respostas da AWS injetadas — sem chamada de rede na suíte.
- **Fecha:** R5 / A6.

## T2 — Pedido formal à infraestrutura  ✅ FEITA

- **O quê:** e-mail com o diagnóstico, os números medidos e as duas ações: a ponte
  (Opção A) e a estrutural (Opção B).
- **Como:** usar o skill `dev-request`.
- **Depende de:** T1 (o e-mail cita o comando que a infra pode rodar para conferir).
- **Pronto quando:** contém — os IDs `subnet-0d460c6b6a2e2a3b5` (3–4 livres) e
  `subnet-0d9e97a0a978638e5` (0 livres); a tabela das 4 subnets privadas; os CIDRs
  `172.18.32.128/26` e `172.18.32.192/26` com a justificativa de que
  `172.18.32.112/28` + `172.18.32.128/25` estão livres; a route table e o SG a
  replicar; a lista dos 14 projetos a repontar; e as 3 questões em aberto da spec —
  com a do `SONAR_URL` em destaque, por ser a única que pode tornar tudo isto
  desnecessário.
- **Fecha:** R6 / A7.

---

## T3 — ⏳ [INFRA] Ponte: acrescentar `private2-1b` aos 6 projetos de aplicação

- **O quê:** `vpcConfig.subnets` dos projetos `API-PERSONAS`, `API-APP`, `API-AUTH`,
  `API-GATEWAY`, `API-SQUAD` e `FRONTEND` passa de
  `[subnet-0d460c6b6a2e2a3b5]` para
  `[subnet-0d460c6b6a2e2a3b5, subnet-0f5d54dd7c3216183]`.
- **Depende de:** T2.
- **Pronto quando:** os 6 pipelines disparados na mesma janela concluem
  `SUCCEEDED` (A1) — **e** o log de qual subnet cada build usou responde a questão
  em aberto nº 2 (failover entre subnets).
- **Fecha:** R1 parcialmente. **Não** fecha R2 nem R3.

## T4 — ⏳ [INFRA] Subnets `/26` dedicadas a CI

- **O quê:** criar `172.18.32.128/26` (us-east-1a) e `172.18.32.192/26` (us-east-1b),
  privadas, associadas à route table de `private1-1a` (NAT `nat-03f49dd18e2968e55`,
  as 5 rotas de TGW e o endpoint S3 `vpce-07f093c161287aa1e`).
- **Depende de:** T2; resposta à questão em aberto nº 3 (plano de crescimento da VPC).
- **Pronto quando:** `describe-subnets` mostra as duas com
  `AvailableIpAddressCount = 59`, e um build de teste em cada AZ conclui `SUCCEEDED`
  — provando NAT e TGW, **não** apenas a existência da rota
  (ver [[feedback_rota_nao_prova_ingress]]).
- **Fecha:** a base de R2 e R3.

## T5 — ⏳ [INFRA] Repontar os 14 projetos CodeBuild

- **O quê:** `vpcConfig.subnets` dos 6 de aplicação **e** dos 8 `AIRA-*` com VPC passa a
  apontar só para as duas subnets de CI. `private3-1c` e `private4-1d` deixam de
  receber ENI de build; `private1-1a` volta a ser só runtime.
- **Depende de:** T4.
- **Pronto quando:** A1, A3, A4 e A5 verificados — inclusive a checagem de que
  nenhuma ENI de RDS, ElastiCache, TGW, VPC endpoint ou CodeStar Connections mudou
  de ID ou saiu de `in-use`.
- **Fecha:** R1, R2, R3, R4.

---

## Verificação final

`node scripts/dev/ci-subnet-headroom.mjs` sai 0 (A6) **e** os 6 builds de uma rajada
real concluem verdes (A1/A2). Um dos dois sozinho não basta: o script pode passar com
o pipeline nunca exercitado, e uma rajada pode passar por sorte de ociosidade — foi
exatamente a sorte que faltou às 13:44 de 02/09.
