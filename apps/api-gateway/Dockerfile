# --- builder ---
FROM node:24.18-alpine AS builder
# Atualiza pacotes do sistema (fecha CVEs de openssl/libcrypto publicados
# após o release da imagem base). Feito também aqui caso o pipeline
# escaneie estágios intermediários.
RUN apk upgrade --no-cache

RUN npm install -g pnpm@9.15.9

WORKDIR /repo
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
COPY apps/api-gateway/package.json apps/api-gateway/
COPY packages/tsconfig/package.json packages/tsconfig/
COPY packages/eslint-config/package.json packages/eslint-config/
COPY packages/shared-types/package.json packages/shared-types/
COPY scripts/ scripts/

RUN pnpm install --frozen-lockfile

COPY packages packages
COPY apps/api-gateway apps/api-gateway

WORKDIR /repo/apps/api-gateway
RUN pnpm build

# --- runner ---
FROM node:24.18-alpine AS runner
# Atualiza libssl3/libcrypto3 (e musl, busybox, zlib etc.) para as versões
# corrigidas do repositório Alpine — é isso que fecha as CVEs de openssl
# herdadas da imagem base neste estágio final.
RUN apk upgrade --no-cache

WORKDIR /repo
COPY --from=builder /repo/pnpm-workspace.yaml /repo/package.json /repo/pnpm-lock.yaml* ./
COPY --from=builder /repo/apps/api-gateway/package.json apps/api-gateway/
COPY --from=builder /repo/packages packages
COPY --from=builder /repo/scripts scripts/

# O pnpm é ferramenta de build DESTE estágio, não de runtime — o CMD é `node dist/…`.
# Instalar, usar e remover no mesmo RUN mantém o gerenciador fora da imagem final, o que
# elimina a CVE-2024-53866 por ausência (e não só por versão). O `npm`/`yarn` embutidos na
# imagem base também nunca são usados em runtime e saem pelo mesmo motivo. O `--filter`
# restringe o install ao subgrafo do api-gateway: sem ele, `pnpm install --prod` na raiz do
# workspace instala as `dependencies` PRÓPRIAS de CADA pacote presente — incluindo as do
# @aira/eslint-config (que são devDependency do api-gateway, mas "prod" do ponto de vista
# do próprio eslint-config), trazendo js-yaml/brace-expansion vulneráveis para o runtime.
# Ver .specs/features/inspector-cve-remediacao/ (INSP-11, DD-3b).
RUN npm install -g pnpm@9.15.9 \
 && pnpm install --frozen-lockfile --prod --filter="./apps/api-gateway..." \
 && npm rm -g pnpm \
 && rm -rf /root/.cache/pnpm /root/.local/share/pnpm /root/.local/state/pnpm \
 && rm -rf /usr/local/lib/node_modules/npm \
           /usr/local/bin/npm /usr/local/bin/npx \
           /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
           /usr/local/include/node

COPY --from=builder /repo/apps/api-gateway/dist apps/api-gateway/dist

WORKDIR /repo/apps/api-gateway
ENV NODE_ENV=production
EXPOSE 3000
USER node
CMD ["node", "dist/server.js"]