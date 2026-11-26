# Falha no CodeBuild do web — linha `docker build` indevida

## Sintoma

O projeto CodeBuild **`FRONTEND`** (conta AIRA-DEV `546494700342`, região **us-east-1**;
ECR de destino em sa-east-1) falhava na fase `post_build`:

```
COPY apps/web/package.json apps/web/  -> "/apps/web/package.json": not found
COPY pnpm-workspace.yaml ...          -> "/pnpm-workspace.yaml": not found
```

## Diagnóstico (config real do projeto)

O buildspec é **inline no projeto** (não versionado no repo) e o source é o **monorepo
completo**. O pipeline real publica o front via **Vite → S3**:

```yaml
build:
  - cd apps/web              # working dir persiste entre comandos/fases no CodeBuild
  - pnpm run build
post_build:
  - aws s3 sync dist s3://frontend-aira-plataform-dev --delete   # deploy real do front
  - docker build -t 546494700342.dkr.ecr.sa-east-1.amazonaws.com/$REPO:$IMAGE .  # ← falha
```

**Causa raiz:** o `cd apps/web` da fase `build` persiste na `post_build`, então o
`docker build .` roda com contexto = `apps/web`. Como o `apps/web/Dockerfile` é um build de
monorepo (depende de `packages/web/*` e dos manifestos da raiz, que ficam fora de `apps/web`),
os `COPY` falham.

A linha `docker build` ainda estava **incompleta** (sem `docker login` no ECR e sem
`docker push`) e apontava para o **Dockerfile de dev** (vite/HMR na 5800) — sem propósito de
produção, já que o front é servido via S3.

## Resolução

A linha `docker build` foi adicionada por engano a um pipeline que já funcionava (Vite→S3).
**Decisão (usuário, 2026-06-13): remover a linha.** Nenhuma imagem container do web é necessária.

Mudança a aplicar no buildspec inline do projeto `FRONTEND` (console — o SSO atual não tem
`codebuild:UpdateProject`): remover a última linha de `post_build`:

```diff
   post_build:
     commands:
       - echo Sincronizando com o S3...
       - aws s3 sync dist s3://frontend-aira-plataform-dev --delete
-      - docker build -t 546494700342.dkr.ecr.sa-east-1.amazonaws.com/$REPO:$IMAGE .
```

Backup do buildspec original: `/tmp/aira-codebuild/FRONTEND-buildspec.backup.yml`.

## Observações / limpeza opcional

- Variáveis de ambiente do projeto `REPO`, `IMAGE`, `CONTAINER_SERVICE` foram adicionadas
  para esse docker build e ficam órfãs — podem ser removidas.
- `apps/web/Dockerfile` (dev, vite na 5800) é de uso local e **permanece** — não tem relação
  com o pipeline.
- Não foi necessário versionar nenhum buildspec no repo (o buildspec do `FRONTEND` é inline).
