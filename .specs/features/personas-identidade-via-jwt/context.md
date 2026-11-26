# Contexto — decisões do usuário (2026-08-19)

Quatro áreas cinzentas da `spec.md` foram fechadas. Registro aqui o que foi decidido, o que isso
exclui e a consequência que a implementação tem de respeitar.

## D1 — `user_id` vem do `sub` (nada muda em api-auth e api-gateway)

**Decisão:** reusar o claim `sub`, que **já é** `public.users.id`, propagado pelo gateway em
`x-user-sub`. Nenhum claim novo, nenhum header novo.

**Por quê:** o pedido original ("o JWT deve conter o user_id") já está satisfeito — o que faltava
era a api-personas **usar** o que chega. Um claim `user_id` duplicado exigiria mexer em 3 serviços
e conviveria com o `sub` sem ganho funcional.

**Consequência:** `get_current_user_id` deixa de consultar `public.users` por e-mail e deixa de
manter cache. O e-mail continua chegando em `x-user-email`, mas **não** é mais identidade.

**Trava de segurança que sustenta a decisão:** o gateway aceita **um único emissor** (chave RS256
estática da api-auth, `iss` obrigatório — `api-gateway/src/plugins/auth.ts:48-56`). Se um dia
houver um segundo emissor cujo `sub` não seja `public.users.id`, esta decisão precisa ser revista.

## D2 — Tenant híbrido: JWT para não-MJV, `x-customer-id` para MJV

**Decisão:** usuário sem role MJV → tenant = `x-tenant-id` (derivado do claim, zero query).
Usuário `mjv-admin`/`mjv-member` → mantém a resolução atual por `x-customer-id`
(admin honra sem validar; member valida atribuição), e sem `x-customer-id` cai no customer default.

**Por quê:** o claim `tenant_id` do JWT é sempre o tenant **de origem** do usuário —
`find-user-by-email.use-case.ts:20-25` devolve o tenant do próprio usuário e usa o parâmetro
`tenantId` só para resolver feature flags. Confiar cegamente no claim faria o MJV ver o próprio
tenant em vez do cliente selecionado. É a decisão C-4 já registrada no `STATE.md` para o
`api-ai-squad`, aplicada aqui pelo mesmo motivo.

**Consequência não-óbvia:** os três SQL de MJV/tenant em `user_directory.py` casam por
`u.keycloak_id = :sub`, e o `sub` **não é mais** um `keycloak_id`. O ramo MJV só funciona depois
de corrigir o `JOIN` para `u.id = :sub`. A decisão “híbrida” **não** dispensa esse conserto.

**Follow-up conhecido (fora de escopo):** o front **não** envia `x-customer-id` nas rotas de
personas (só em entrevistas e squad — `personas-api.ts` chama sem header). Um `mjv-admin` com
cliente C selecionado vê, em grupos, o *customer default* e não C. É o comportamento de hoje;
esta entrega não o altera nem o piora.

## D3 — Backfill por migration

**Decisão:** nova migration Alembic preenche `tenant_id` a partir de `public.users.tenant_id` do
dono (`user_id`), apenas nas linhas que ainda estão no tenant constante
`00000000-0000-0000-0000-000000000000`.

**Por quê:** a migration `j0e1f2a3b4c5` gravou esse valor constante em 100% das linhas. Passar a
filtrar pelo tenant real sem backfill esconderia todo o acervo existente.

**Consequência:** linhas cujo `user_id` não existe em `public.users` **permanecem** em `0000…` e
seguem invisíveis — a migration precisa **contar e logar** essas linhas em vez de falhar em
silêncio. Aplicar exige VPN + SSO (`aws_aira_plataform`) e `DATABASE_URL` do secret, em dev,
homolog e produção, na mesma ordem do deploy.

## D4 — Alcance: todo o seam de auth da api-personas

**Decisão:** mudar `adapters/http/auth.py` inteiro (as duas dependências), não só as rotas de grupos.

**Por quê:** `get_current_user_id` e `_resolve_tenant_id` servem grupos, personas, entrevistas,
questionários e orquestração. Mudar só grupos criaria duas identidades convivendo — criação
gravando dono resolvido por e-mail e listagem filtrando por tenant do token.

**Consequência:** a suíte de `tests/e2e/test_auth.py` e as de rotas são o gate real da entrega, e
o blast radius é o serviço todo — não apenas a tela de grupos.
