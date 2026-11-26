# Keycloak Config Analysis — Tasks

**Design**: `.specs/features/keycloak-config-analysis/design.md`
**Status**: Done

---

## Execution Plan

### Phase 1: Script de Coleta (Sequencial)

Construção do script `audit-keycloak.mjs` em camadas.

```
T1 → T2 → T3
```

### Phase 2: Execução de Coleta (Paralelo possível)

Com o script pronto, coletar dados dos dois KC. Paralelo **somente se** credenciais KC AWS disponíveis.

```
T3 ──┬──→ T4 (KC local)  ──┐
     └──→ T5 (KC AWS)    ──┴──→ T6
```

> Se credenciais AWS não estiverem disponíveis: T4 → T5 (T5 manual/template) → T6

### Phase 3: Análise e Remediação (Sequencial)

```
T6 → T7
```

---

## Task Breakdown

### T1: Criar script `audit-keycloak.mjs` com coleta do KC local

**What**: Criar `scripts/dev/audit-keycloak.mjs` com autenticação admin (master/admin-cli) e função `collectRealmConfig` que extrai todas as 12 dimensões de um KC via Admin REST API
**Where**: `scripts/dev/audit-keycloak.mjs`
**Depends on**: Nenhuma
**Reuses**: Padrão de `scripts/dev/configure-keycloak.mjs` — `getAdminToken()`, `getJson()`, padrão fetch nativo Node 24
**Requirement**: KCA-01, KCA-02, KCA-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Funções a implementar**:
```
getAdminToken(kcUrl, admin, password) → string
getJson(url, headers) → any
collectRealmConfig(kcUrl, adminToken, realm, clientId) → RealmSnapshot
  ├── getRealmSettings()          → token lifespans, login options
  ├── getServerFeatures()         → features ativas (/admin/serverinfo)
  ├── getClients()                → lista todos os clients
  ├── getClientDetails(uuid)      → mappers, redirect URIs, grant types
  ├── getServiceAccountRoles(uuid)→ realm roles + client roles do SA
  ├── getRealmRoles()             → todas as realm roles
  └── getIdentityProviders()      → IdPs + seus mappers
```

**Done when**:
- [ ] Arquivo criado em `scripts/dev/audit-keycloak.mjs`
- [ ] Suporte a flags `--local-only` e `--skip-aws`
- [ ] Lê env vars: `KC_LOCAL_URL`, `KC_LOCAL_ADMIN`, `KC_LOCAL_ADMIN_PW`, `KC_LOCAL_REALM`, `KC_LOCAL_CLIENT` (com defaults de dev)
- [ ] Execução `KC_LOCAL_REALM=aira KC_LOCAL_CLIENT=aira-auth node scripts/dev/audit-keycloak.mjs --local-only --dry-run` imprime JSON estruturado no stdout sem erros
- [ ] Coleta ao menos: realm settings, clients com tipo/grants, realm roles, IdPs, service account roles do client principal

**Tests**: none (script de dev — fora do matrix do TESTING.md)
**Gate**: execução manual `node scripts/dev/audit-keycloak.mjs --local-only --dry-run` → JSON válido no stdout

**Verify**:
```bash
node scripts/dev/audit-keycloak.mjs --local-only --dry-run | node -e "const d=JSON.parse(require('fs').readFileSync('/dev/stdin','utf8')); console.log('clients:', d.clients.length, 'roles:', d.realmRoles.length)"
# Esperado: clients: >=4 roles: >=5
```

**Commit**: `feat(scripts): adicionar script audit-keycloak com coleta de RealmSnapshot`

---

### T2: Adicionar `compareSnapshots` ao script

**What**: Implementar a função `compareSnapshots(local, aws)` no `audit-keycloak.mjs` que compara dois `RealmSnapshot` dimensão a dimensão e retorna `GapReport` com status `OK | DIVERGENT | MISSING` e campo de impacto para cada item
**Where**: `scripts/dev/audit-keycloak.mjs` (adicionar ao arquivo existente)
**Depends on**: T1
**Reuses**: Estrutura `GapItem` do design; lista das 12 dimensões críticas do `design.md`
**Requirement**: KCA-08

**Tools**:
- MCP: NONE
- Skill: NONE

**Dimensões a comparar** (em ordem de criticidade):
1. `serverFeatures` inclui `token-exchange`
2. Client principal existe e está enabled
3. `serviceAccountsEnabled` no client
4. Service account roles: `manage-users`, `view-users`, `view-realm`, `impersonation`
5. Grant types: `directAccessGrantsEnabled`, `standardFlowEnabled`
6. Protocol mapper `app_role` presente
7. Protocol mapper `tenant_id` presente
8. Realm roles obrigatórias presentes
9. IdP com alias correto configurado
10. `redirectUris` do client
11. Token lifespans (access, SSO session)
12. Versão do KC (informacional)

**Done when**:
- [ ] `compareSnapshots` exportada/chamável internamente
- [ ] Cada item do `GapReport` tem: `dimension`, `local`, `aws`, `status`, `impact`, `remediationType`
- [ ] `remediationType` é `"additive"`, `"requires-mjv"` ou `"none"`
- [ ] `"requires-mjv"` atribuído a: features do servidor (`token-exchange`), mudanças em client existente que não sejam aditivas
- [ ] Teste rápido: rodar com dois snapshots idênticos → todos os status = `"OK"`

**Tests**: none
**Gate**: execução `node scripts/dev/audit-keycloak.mjs --local-only --dry-run --compare-self` → output mostra `summary: { ok: N, divergent: 0, missing: 0 }`

**Commit**: `feat(scripts): implementar compareSnapshots no audit-keycloak`

---

### T3: Adicionar `generateMarkdown` e CLI completa ao script

**What**: Implementar `generateMarkdown(localSnapshot, awsSnapshot, gapReport)` que gera os 3 arquivos `.md` em `.specs/features/keycloak-config-analysis/` e a CLI completa do script com `--local-only`, `--skip-aws`, `--dry-run`, `--output-dir`
**Where**: `scripts/dev/audit-keycloak.mjs` (adicionar ao arquivo existente)
**Depends on**: T2
**Reuses**: Template de markdown do design.md (seção Artefatos de Saída)
**Requirement**: KCA-01, KCA-04, KCA-08, KCA-09

**Tools**:
- MCP: NONE
- Skill: NONE

**Arquivos gerados**:
- `local-config.md` — snapshot local com timestamp de coleta
- `aws-config.md` — snapshot AWS com timestamp (ou template com `[PREENCHER]` se `--skip-aws`)
- `gap-analysis.md` — tabela com colunas `Dimensão | Local | AWS | Status | Impacto | Remediação`

**Done when**:
- [ ] `node scripts/dev/audit-keycloak.mjs --local-only` cria `local-config.md` e `aws-config.md` (template) em `.specs/features/keycloak-config-analysis/`
- [ ] `local-config.md` tem seções: Realm Settings, Server Features, Clients, Realm Roles, Identity Providers, Service Account Roles
- [ ] `aws-config.md` como template tem marcadores `[PREENCHER]` em todas as seções quando `--skip-aws`
- [ ] `gap-analysis.md` gerado mesmo com `--skip-aws` (mostra `MISSING` para todas as dimensões não preenchidas)
- [ ] Script é idempotente — re-execução sobrescreve os arquivos sem erro

**Tests**: none
**Gate**: `node scripts/dev/audit-keycloak.mjs --local-only --output-dir .specs/features/keycloak-config-analysis && ls .specs/features/keycloak-config-analysis/*.md | wc -l` → `3`

**Commit**: `feat(scripts): adicionar generateMarkdown e CLI completa ao audit-keycloak`

---

### T4: Executar coleta KC local e produzir `local-config.md` [P]

**What**: Executar `audit-keycloak.mjs --local-only` contra o KC local em execução e produzir o arquivo `local-config.md` completo e revisado
**Where**: `.specs/features/keycloak-config-analysis/local-config.md` (arquivo gerado)
**Depends on**: T3 + KC local rodando (`docker compose up keycloak`)
**Reuses**: Script de T3; dados do `docker/keycloak/realm-aira.json` para validação cruzada
**Requirement**: KCA-01, KCA-02, KCA-03

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] KC local está rodando (`docker compose ps keycloak` → STATUS healthy)
- [ ] `node scripts/dev/audit-keycloak.mjs --local-only` executa sem erros
- [ ] `local-config.md` gerado com dados reais (não `[PREENCHER]`)
- [ ] Todas as seções preenchidas: Realm Settings, Server Features (token-exchange ✅), Clients (≥4), Realm Roles (≥5), IdPs (google), Service Account Roles do `aira-auth`
- [ ] Cruzamento manual com `realm-aira.json` — sem divergências inesperadas

**Tests**: none
**Gate**: `grep -c "PREENCHER" .specs/features/keycloak-config-analysis/local-config.md` → `0` (nenhum campo pendente)

**Verify**:
```bash
# Confirmar que token-exchange está documentado como ativo
grep "token-exchange" .specs/features/keycloak-config-analysis/local-config.md
# Confirmar roles presentes
grep -E "mjv-member|mjv-admin|customer-member|customer-admin" .specs/features/keycloak-config-analysis/local-config.md
```

**Commit**: `docs(keycloak-config-analysis): adicionar snapshot KC local coletado`

---

### T5: Coletar configuração KC AWS e produzir `aws-config.md` [P]

**What**: Coletar a configuração do Keycloak AWS (realm `MJV-Aira-dev`, cliente `mjv-aira-plataform-dev`) via Admin API (se credenciais disponíveis) ou via KC Admin Console manualmente, e produzir `aws-config.md` completo
**Where**: `.specs/features/keycloak-config-analysis/aws-config.md` (arquivo gerado ou preenchido)
**Depends on**: T3
**Reuses**: Template gerado por T3; script de T3 com vars `KC_AWS_*`
**Requirement**: KCA-04, KCA-05, KCA-06, KCA-07

**Tools**:
- MCP: NONE
- Skill: NONE

**Dois caminhos possíveis**:

**Caminho A — Script automático** (se credenciais disponíveis):
```bash
KC_AWS_URL=https://key-cloak-dev.mjvmobile.com.br \
KC_AWS_ADMIN=<admin> \
KC_AWS_ADMIN_PW=<pw> \
KC_AWS_REALM=MJV-Aira-dev \
KC_AWS_CLIENT=mjv-aira-plataform-dev \
node scripts/dev/audit-keycloak.mjs --skip-local
```

**Caminho B — Manual** (fallback):
1. Acessar `https://key-cloak-dev.mjvmobile.com.br/admin` com conta MJV
2. Realm `MJV-Aira-dev` → preencher cada seção do template `aws-config.md`
3. Focar em: client `mjv-aira-plataform-dev` → Settings, Credentials, Service Account Roles, Mappers
4. Realm Settings → token lifespans
5. Identity Providers → alias, google client ID, mappers
6. Realm Roles → listar todas

**Done when**:
- [ ] `aws-config.md` sem marcadores `[PREENCHER]` nas seções críticas (dimensões 1-9)
- [ ] `serviceAccountsEnabled` documentado (sim/não) para `mjv-aira-plataform-dev`
- [ ] Service account roles do client listadas (ou "nenhuma" se ausentes)
- [ ] Protocol mappers listados (ou "nenhum" se ausentes)
- [ ] Versão do KC AWS documentada (KC 26.6.2 conforme memória — confirmar)
- [ ] `token-exchange` feature: documentado como ativo ou inativo no servidor

**Tests**: none
**Gate**: `grep -c "PREENCHER" .specs/features/keycloak-config-analysis/aws-config.md` → `0` nas seções 1-9

**Commit**: `docs(keycloak-config-analysis): adicionar snapshot KC AWS coletado`

---

### T6: Gerar `gap-analysis.md` com tabela comparativa e plano de remediação

**What**: Executar `audit-keycloak.mjs` com ambos os snapshots disponíveis para gerar `gap-analysis.md` final; revisar e enriquecer manualmente com impactos de negócio e ações de remediação concretas
**Where**: `.specs/features/keycloak-config-analysis/gap-analysis.md`
**Depends on**: T4, T5
**Reuses**: Saída automática do script + design.md seção "Dimensões Cobertas"
**Requirement**: KCA-08, KCA-09, KCA-10, KCA-11

**Tools**:
- MCP: NONE
- Skill: NONE

**Done when**:
- [ ] `gap-analysis.md` gerado com todas as 12 dimensões avaliadas
- [ ] Cada linha tem status `✅ OK`, `⚠️ DIVERGENTE` ou `❌ AUSENTE`
- [ ] Items com `❌` têm impacto descrito (qual flow quebra e como)
- [ ] Items com `❌` têm ação de remediação classificada como `Aditivo` ou `Requer MJV`
- [ ] `summary` no topo: contagem de OK / divergentes / ausentes
- [ ] Seção "Flows testados" documentada: quais flows foram testados ao vivo no KC AWS e resultado (200/erro)
- [ ] Seção "JWT inspecionado" com claims presentes e ausentes no token do KC AWS

**Tests**: none
**Gate**: `grep -cE "(✅|⚠️|❌)" .specs/features/keycloak-config-analysis/gap-analysis.md` → `≥12` linhas com status

**Verify**:
```bash
# Todas as 12 dimensões estão presentes
grep -c "token-exchange\|serviceAccountsEnabled\|manage-users\|impersonation\|app_role\|tenant_id\|mjv-member\|GoogleAuth\|redirectUris\|accessTokenLifespan\|directAccessGrantsEnabled\|KC_VERSION" .specs/features/keycloak-config-analysis/gap-analysis.md
```

**Commit**: `docs(keycloak-config-analysis): gap analysis completo KC local vs AWS`

---

### T7: Criar script de remediação `apply-kc-aws-gaps.mjs`

**What**: Criar `scripts/dev/remediation/apply-kc-aws-gaps.mjs` que aplica apenas as mudanças aditivas identificadas no `gap-analysis.md` ao KC AWS — protocol mappers ausentes, realm roles faltantes, service account roles faltantes, redirect URIs, e criação do client se não existir
**Where**: `scripts/dev/remediation/apply-kc-aws-gaps.mjs`
**Depends on**: T6 (gap-analysis.md define o que aplicar)
**Reuses**: Padrão de `configure-keycloak.mjs` — `ensureXxx()`, `postJson()`, read-before-write idempotente
**Requirement**: KCA-09, KCA-12

**Tools**:
- MCP: NONE
- Skill: NONE

**Restrições hard**:
- Nunca usar DELETE ou PUT que sobrescreva recurso existente
- Cada operação deve ser idempotente (verificar antes de criar)
- Items classificados como `"requires-mjv"` devem ser apenas logados, não executados

**Funções a implementar** (baseadas nos gaps do T6):
```
ensureRealmRoles(auth, realm, roles[])        → cria roles ausentes
ensureProtocolMapper(auth, realm, clientUuid, mapper) → cria mapper se ausente
ensureServiceAccountRoles(auth, realm, clientUuid, roles[]) → atribui roles ao SA
ensureRedirectUris(auth, realm, clientUuid, uris[]) → adiciona URIs ausentes (PUT merge)
ensureClientExists(auth, realm, clientConfig) → cria client se não existe
reportRequiresMjv(items[])                    → lista o que só a MJV pode fazer
```

**Done when**:
- [ ] Script criado em `scripts/dev/remediation/apply-kc-aws-gaps.mjs`
- [ ] Suporte a flag `--dry-run` que loga ações sem executar
- [ ] Testado em `--dry-run` contra KC local com realm `aira` como alvo de teste
- [ ] Seção "REQUER MJV" listada no stdout ao final (itens não aplicáveis)
- [ ] Script idempotente — segunda execução não gera erros nem duplicatas
- [ ] Execução `--dry-run` contra KC local sem erros: `KC_AWS_URL=http://localhost:8080 KC_AWS_REALM=aira ... node scripts/dev/remediation/apply-kc-aws-gaps.mjs --dry-run`

**Tests**: none
**Gate**: `node scripts/dev/remediation/apply-kc-aws-gaps.mjs --dry-run 2>&1 | grep -c "DRY-RUN"` → `≥1`

**Commit**: `feat(scripts): adicionar script de remediação aditiva apply-kc-aws-gaps`

---

## Parallel Execution Map

```
Phase 1 — Script (Sequencial):
  T1 ──→ T2 ──→ T3

Phase 2 — Coleta (Paralelo se credenciais AWS disponíveis):
  T3 completo, então:
    ├── T4 [P]  (KC local — sempre disponível)
    └── T5 [P]  (KC AWS  — requer credenciais ou coleta manual)
  
  Se credenciais AWS indisponíveis: T4 → T5 (sequencial, T5 manual)

Phase 3 — Análise e Remediação (Sequencial):
  T4 + T5 completos, então:
    T6 ──→ T7
```

---

## Task Granularity Check

| Task | Escopo | Status |
|------|--------|--------|
| T1: Criar script com coleta KC | 1 arquivo, funções de leitura | ✅ Granular |
| T2: Adicionar compareSnapshots | 1 função de comparação | ✅ Granular |
| T3: Adicionar generateMarkdown + CLI | 1 função de output + CLI wiring | ✅ Granular |
| T4: Executar coleta KC local | 1 operação → 1 arquivo .md | ✅ Granular |
| T5: Coletar KC AWS | 1 operação → 1 arquivo .md | ✅ Granular |
| T6: Gerar gap-analysis.md | 1 documento + revisão | ✅ Granular |
| T7: Script de remediação | 1 arquivo, funções ensure* | ✅ Granular |

---

## Diagram-Definition Cross-Check

| Task | Depends On (task body) | Diagrama Mostra | Status |
|------|------------------------|-----------------|--------|
| T1 | Nenhuma | Início do Phase 1 | ✅ Match |
| T2 | T1 | T1 → T2 | ✅ Match |
| T3 | T2 | T2 → T3 | ✅ Match |
| T4 [P] | T3 | T3 → T4 (branch paralela) | ✅ Match |
| T5 [P] | T3 | T3 → T5 (branch paralela) | ✅ Match |
| T6 | T4, T5 | T4 + T5 → T6 | ✅ Match |
| T7 | T6 | T6 → T7 | ✅ Match |

T4 e T5 não dependem um do outro → paralelo válido ✅

---

## Test Co-location Validation

Scripts de dev (`scripts/dev/`) não aparecem no Test Coverage Matrix do `TESTING.md` — esses scripts são utilitários operacionais, não camadas de aplicação testadas automaticamente. `Tests: none` é válido para todas as tasks desta feature.

| Task | Camada Criada/Modificada | Matrix Exige | Task Diz | Status |
|------|--------------------------|--------------|----------|--------|
| T1 | `scripts/dev/` (utilitário dev) | — (fora do matrix) | none | ✅ OK |
| T2 | `scripts/dev/` (utilitário dev) | — (fora do matrix) | none | ✅ OK |
| T3 | `scripts/dev/` (utilitário dev) | — (fora do matrix) | none | ✅ OK |
| T4 | `.specs/` (documentação) | — (fora do matrix) | none | ✅ OK |
| T5 | `.specs/` (documentação) | — (fora do matrix) | none | ✅ OK |
| T6 | `.specs/` (documentação) | — (fora do matrix) | none | ✅ OK |
| T7 | `scripts/dev/remediation/` (utilitário dev) | — (fora do matrix) | none | ✅ OK |

Nenhuma violação de co-location. ✅

---

## Requirement Traceability

| Requirement ID | Task(s) | Status |
|----------------|---------|--------|
| KCA-01 | T1, T3, T4 | Pending |
| KCA-02 | T1, T4 | Pending |
| KCA-03 | T1, T4 | Pending |
| KCA-04 | T3, T5 | Pending |
| KCA-05 | T5 | Pending |
| KCA-06 | T5 | Pending |
| KCA-07 | T5 | Pending |
| KCA-08 | T2, T6 | Pending |
| KCA-09 | T3, T6, T7 | Pending |
| KCA-10 | T6 | Pending |
| KCA-11 | T6 | Pending |
| KCA-12 | T7 | Pending |

**Coverage**: 12 requirements, 12 mapeados ✅
