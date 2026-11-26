# --- builder ---
    FROM node:24.18-alpine AS builder
    # Atualiza pacotes do sistema (fecha CVEs de openssl/libcrypto publicados
    # após o release da imagem base). Feito também aqui caso o pipeline
    # escaneie estágios intermediários.
    RUN apk upgrade --no-cache
    
    RUN npm install -g pnpm@9.15.9
    
    WORKDIR /repo
    COPY pnpm-workspace.yaml package.json pnpm-lock.yaml* ./
    COPY apps/api-app/package.json apps/api-app/
    COPY packages/tsconfig/package.json packages/tsconfig/
    COPY packages/eslint-config/package.json packages/eslint-config/
    COPY packages/shared-types/package.json packages/shared-types/
    COPY scripts/ scripts/
    
    RUN pnpm install --frozen-lockfile
    
    COPY packages packages
    COPY apps/api-app apps/api-app
    
    WORKDIR /repo/apps/api-app
    RUN pnpm prisma:generate
    RUN pnpm build
    
    # --- runner ---
    FROM node:24.18-alpine AS runner
    # 1) apk upgrade: traz libssl3/libcrypto3 (e musl, busybox, zlib etc.) para as
    #    versões corrigidas do repositório Alpine — é isso que fecha as CVEs de
    #    openssl herdadas da imagem base, não apenas o add.
    # 2) apk add openssl: continua necessário para o Prisma query engine no Alpine.
    RUN apk upgrade --no-cache \
     && apk add --no-cache openssl
    
    WORKDIR /repo
    COPY --from=builder /repo/pnpm-workspace.yaml /repo/package.json /repo/pnpm-lock.yaml* ./
    COPY --from=builder /repo/apps/api-app/package.json apps/api-app/
    COPY --from=builder /repo/packages packages
    COPY --from=builder /repo/scripts scripts/
    
    COPY --from=builder /repo/apps/api-app/dist apps/api-app/dist
    COPY --from=builder /repo/apps/api-app/prisma apps/api-app/prisma
    COPY --from=builder /repo/apps/api-app/prisma.config.ts apps/api-app/prisma.config.ts
    
    RUN npm install -g pnpm@9.15.9 \
     && pnpm install --frozen-lockfile --prod --no-optional --filter="./apps/api-app..." \
     && cd /repo/apps/api-app \
     && pnpm dlx prisma@7.8.0 generate \
     && npm rm -g pnpm \
     && rm -rf /root/.cache/pnpm /root/.local/share/pnpm /root/.local/state/pnpm \
     && rm -rf /usr/local/lib/node_modules/npm \
        /usr/local/bin/npm /usr/local/bin/npx \
        /opt/yarn-v* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
        /usr/local/include/node
    
    WORKDIR /repo/apps/api-app
    ENV NODE_ENV=production
    EXPOSE 3001
    USER node
    CMD ["node", "dist/main.js"]