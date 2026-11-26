FROM node:24.18-alpine AS base
# Atualiza pacotes do sistema (libssl3/libcrypto3, musl, busybox etc.) para as
# versões corrigidas do repositório Alpine — fecha CVEs de openssl publicados
# após o release da imagem base. Como builder e runner herdam de `base`,
# o upgrade vale para os dois estágios.
RUN apk upgrade --no-cache

FROM base AS builder
RUN npm install -g pnpm@9.15.9

WORKDIR /repo
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/api-auth/package.json apps/api-auth/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY scripts/ scripts/

RUN pnpm install --frozen-lockfile

COPY packages packages
COPY apps/api-auth apps/api-auth

WORKDIR /repo/apps/api-auth
RUN pnpm build

FROM base AS runner

WORKDIR /repo
COPY --from=builder /repo/pnpm-workspace.yaml /repo/package.json /repo/pnpm-lock.yaml* ./
COPY --from=builder /repo/apps/api-auth/package.json apps/api-auth/
COPY --from=builder /repo/packages packages
COPY --from=builder /repo/scripts scripts/

# O pnpm é ferramenta de build DESTE estágio, não de runtime — o CMD é `node dist/…`.
# Instalar, usar e remover no mesmo RUN mantém o gerenciador fora da imagem final, o que
# elimina a CVE-2024-53866 por ausência (e não só por versão). O `npm`/`yarn` embutidos na
# imagem base também nunca são usados em runtime e saem pelo mesmo motivo. O `--filter`
# restringe o install ao subgrafo do api-auth: sem ele, `pnpm install --prod` na raiz do
# workspace instala as `dependencies` PRÓPRIAS de CADA pacote presente — incluindo as do
# @aira/eslint-config (que são devDependency do api-auth, mas "prod" do ponto de vista
# do próprio eslint-config), trazendo js-yaml/brace-expansion vulneráveis para o runtime.
# Ver .specs/features/inspector-cve-remediacao/ (INSP-11, DD-3b).
RUN npm install -g pnpm@9.15.9 \
 && pnpm install --frozen-lockfile --prod --filter="./apps/api-auth..." \
 && npm rm -g pnpm \
 && rm -rf /root/.cache/pnpm /root/.local/share/pnpm /root/.local/state/pnpm \
 && rm -rf /usr/local/lib/node_modules/npm \
           /usr/local/bin/npm /usr/local/bin/npx \
           /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
           /usr/local/include/node

COPY --from=builder /repo/apps/api-auth/dist apps/api-auth/dist

WORKDIR /repo/apps/api-auth
ENV NODE_ENV=production
EXPOSE 3002
USER node
CMD ["node", "dist/main.js"]