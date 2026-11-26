# Imagem de desenvolvimento do web (Vite dev server com HMR).
# Build a partir da RAIZ do monorepo:  docker build -f apps/web/Dockerfile -t aira-web-dev .
#
# ATENÇÃO: esta imagem NÃO é a imagem `frontend` publicada no ECR. A que roda em dev é
# `httpd:2.4-alpine` servindo o build estático (`dist/`), e o Dockerfile dela vive FORA
# deste monorepo. O `infra/cdk/lib/pipeline-construct.ts` aponta para este arquivo, mas
# nunca publicou a imagem em uso — não confie nesse mapeamento. Ver o achado A-3 em
# .specs/features/inspector-cve-critical-2026-07/spec.md.
FROM node:24.18-alpine
RUN corepack enable && corepack prepare pnpm@9.15.9 --activate

WORKDIR /repo

# Manifests primeiro p/ aproveitar cache de camada no install.
# O web consome os pacotes workspace @aira/ui (código-fonte) e @aira/design-tokens.
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/web/package.json apps/web/
COPY apps/web/packages/aira-ui/package.json apps/web/packages/aira-ui/
COPY apps/web/packages/aira-design-tokens/package.json apps/web/packages/aira-design-tokens/
COPY scripts/ scripts/

RUN pnpm install --frozen-lockfile=false

# Código-fonte (o .dockerignore mantém node_modules/dist fora do contexto).
# Os pacotes do DS (@aira/ui, @aira/design-tokens) agora vivem em apps/web/packages
# e são copiados junto com o app neste COPY.
COPY apps/web apps/web

WORKDIR /repo/apps/web

# Vite dev na 5800; --host expõe em 0.0.0.0 para ser acessível fora do container.
ENV NODE_ENV=development
EXPOSE 5800
CMD ["pnpm", "exec", "vite", "--port", "5800", "--host"]
