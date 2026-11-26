# SUMMARY — codebuild-subnet-esgotada

**Status: T1 e T2 executadas. T3–T5 são da infra e seguem pendentes** — o build do
`API-PERSONAS` continua vermelho até que a Parte 1 do pedido seja aplicada.

## O que mudou

| Arquivo | Mudança |
|---|---|
| `scripts/dev/ci-subnet-headroom.mjs` | **novo** — mede a folga de IP dos pools de subnet do CodeBuild e reprova abaixo do mínimo |
| `package.json` | entrada `ci:subnet-check` |
| `.specs/features/codebuild-subnet-esgotada/spec.md` | **novo** — diagnóstico, 4 opções avaliadas, R1–R6, A1–A7 |
| `.specs/features/codebuild-subnet-esgotada/tasks.md` | **novo** — T1–T5, separando o que é nosso do que é da infra |
| `.specs/features/codebuild-subnet-esgotada/email-infra.md` | **novo** — pedido formal, pronto para envio (não enviado) |

Nenhum arquivo de aplicação foi tocado. O `buildspec.yml` do api-personas está correto:
o build morre antes de ele ser lido.

## O diagnóstico, em uma linha

Os 6 projetos CodeBuild de aplicação dividem **uma única subnet /28** que ainda
compartilham com ECS, RDS e ElastiCache. Um merge em `homolog` dispara os 6 de uma vez;
havia 3 endereços livres; três builds os tomaram e o quarto — `API-PERSONAS`, o último a
chegar — morreu em 0,6 s com `INSUFFICIENT_SUBNET`.

## Verificação executada

| Critério | Como foi provado | Resultado |
|---|---|---|
| A6 (reprova hoje) | `pnpm ci:subnet-check` contra AIRA-DEV | exit 1; pool de app folga 4 < mín. 6; pool de lambda folga 3 < mín. 8, `private3-1c` em **0** |
| A6 (aprova quando cabe) | `--minimo=1` sobre o mesmo estado | exit 0 |
| Lógica de decisão | `--self-test`, sem rede | **25/25 OK**, incluindo o caso real de 13:45 e sua mutação |
| Falha alta | `--perfil=nao-existe` | exit 1 nomeando a causa — nunca "0 livres" |
| Entrada inválida | `--minimo=abc` | recusa antes de qualquer chamada |
| A7 (pedido escrito) | `email-infra.md` | IDs, CIDRs, route table, SG, os 14 projetos e as 3 perguntas em aberto |

## Achados que corrigiram o enunciado

1. **O pool de lambda tem 8 projetos, não 9.** A primeira redação da spec contava os 10
   projetos `AIRA-*`; dois deles (`AIRA-DEPS-LAYER`, `AIRA-PERSONA-DOMAIN-LAYER`) rodam
   **sem `vpcConfig`** e não consomem ENI. Quem encontrou foi o próprio script, ao
   derivar o pool do estado real em vez de uma lista fixa — spec e tasks foram
   corrigidas (14 projetos com VPC, não 15).
2. **`private3-1c` está com zero endereços livres.** Não era o defeito procurado e
   ninguém tinha registrado: os 8 pipelines de lambda operam hoje sobre 3 endereços de
   `private4-1d`.
3. **Não falta espaço:** 144 dos 256 endereços da VPC (56%) nunca foram alocados.

## Decisões do usuário (02/09/2026)

- **Urgência alta**, não crítica — o bloqueio é de entrega em dev, não incidente de produção.
- **Escopo: ponte + estrutural.** A Opção A entra como ponte porque custa um comando e
  destrava hoje; a Opção B é o que fecha R2 e R3.
- Solicitante: Diogo Miranda, Squad AIRA; custo a estimar pela infra (o pedido não cria
  recurso pago).

## Escolhas técnicas do script, e por quê

- **`aws` CLI em vez de `@aws-sdk`**: a raiz não tem `client-ec2` nem `client-codebuild`,
  e acrescentá-los mexe no `pnpm-lock.yaml`, que é entrada de build dos Dockerfiles de
  `api-app` e `api-gateway`. Risco desproporcional para uma ferramenta de diagnóstico.
- **Pool derivado do `vpcConfig` real**, nunca de lista fixa de projetos: é o que fez o
  script achar o erro de contagem da spec. Uma constante desatualizada é como um
  diagnóstico passa a mentir.
- **Mínimo derivado = nº de projetos do pool** (1 build simultâneo por projeto, que é o
  que a rajada de `homolog` provoca), sobreponível por `--minimo=`.
- **`--self-test` em vez de suíte**: `scripts/dev/` não tem harness de teste no monorepo.
  Mesma solução do `sonar-buildspec-check.mjs`, e a prova inclui a mutação — sem ela, um
  script que reprovasse sempre passaria parecendo correto.
- **"Não medi" nunca vira "medi e deu zero"**: subnet ausente da resposta é erro
  explícito. Credencial vencida devolvendo "0 endereços livres" seria o pior desfecho
  possível para esta ferramenta.

## O que ainda pode tornar tudo isto desnecessário

Se o `SONAR_URL` for público, basta **remover** o `vpcConfig` dos projetos de build e o
problema some sem criar subnet nenhuma — o fonte vem por artefato S3 do CodePipeline, não
do GitLab. Não foi possível verificar deste lado: o secret `sonar/auth` é ilegível pela
role SSO e o CodeBuild mascara o valor no log (`ANALYSIS SUCCESSFUL … ***/dashboard`).
`sonar*.mjv.com.br` não resolve publicamente e a subnet tem rotas de TGW corporativas —
indício forte de host interno, **não conclusivo**. É a primeira das três perguntas do
e-mail, e está marcada como tal.

## Próximo passo

Enviar `email-infra.md`. Depois da Parte 1, rodar `pnpm ci:subnet-check` **com os builds
em execução** e disparar os 6 pipelines na mesma janela (A1/A3) — o script com o cluster
ocioso mede otimista.
