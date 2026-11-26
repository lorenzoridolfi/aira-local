# Contexto — decisões do usuário (02/09/2026)

Decisões tomadas antes da execução, com o diagnóstico do RDS dev na mão.

## D-1 — O acervo legado vai para o tenant `mjv.com.br`

**Escolha:** backfill das 36 sessões de `00000000-…0000` para
`9fbac780-67a9-407d-99c8-9796b77a3578` ("mjv.com.br", 8 usuários MJV).

**Alternativas descartadas:** deixá-las órfãs no tenant de bypass (o dado some da tela de todos)
e apagá-las (perda definitiva).

**Por quê:** as 36 são `done`, de 19/08 a 02/09, dos squads `opportunity-committee` (27) e
`simulacao-de-impactos` (9) — perfil de teste interno da equipe MJV, que é dona de 8 das 13
contas. `crew.sessions` não tem coluna de dono, então **qualquer** destino é inferência; este é o
tenant onde os usuários MJV caem por padrão depois do fix (sem cliente selecionado e com
`mjv_customer_assignments` vazia).

⚠ **Limite conhecido e aceito:** um usuário MJV que tenha um cliente SELECIONADO no switcher
resolve para o tenant daquele cliente e **não** verá as 36. Elas aparecem quando ele estiver sem
cliente selecionado.

## D-2 — MJV sem cliente resolvido opera no PRÓPRIO tenant do token

**Escolha:** precedência `x-customer-id` > `customer_default_mjv` > `x-tenant-id` do token > 401.

**Alternativa descartada:** 401 quando não há cliente resolvido.

**Por quê:** paridade exata com a `api-personas` (`f6e45c1f`), e o mesmo motivo empírico:
`public.mjv_customer_assignments` está **vazia** e 8 de 13 usuários são MJV — a alternativa
estrita derrubaria a tela para a maioria de quem a usa hoje.

## D-3 — Escopo limitado à resolução de tenant do `api-ai-squad`

**Escolha:** `tenant.py`, `user_directory.py`, `models.py`, uma migration e os testes. Sem tocar
front, gateway, api-auth nem infra.

**Alternativa descartada:** incluir o fechamento da regra do ALB que publica `/squad/*` fora do
gateway.

**Por quê:** a exposição do ALB é risco pré-existente, já registrado em spec e em memória; é
trabalho de infra com blast radius próprio e não é o que faz a tela mostrar sessão alheia hoje.

## D-4 — O backfill é runbook, não migration (derivada de D-1)

O destino é o UUID de um tenant específico do banco de dev. Numa migration, ele seria aplicado a
qualquer ambiente que rodasse o Alembic — inclusive onde esse tenant não existe. A `api-personas`
pôde usar migration porque lá o destino era derivável por JOIN; aqui não há coluna de dono.

## D-5 — `x-tenant-id` igual ao tenant de bypass é tratado como ausente

Não foi perguntado ao usuário: é consequência direta de D-1..D-3 e do dado medido (nenhum dos 13
usuários vive no tenant `…0000`). O gateway ainda tem `claims.tenant_id ?? DEFAULT_DEV_TENANT_ID`
(`auth.helpers.ts:163`); aceitar esse valor aqui reabriria o balde compartilhado que a entrega
inteira existe para fechar. Registrado como `SQTR-05` — se algum ambiente emitir token sem o
claim, o efeito é 401 (ruidoso e diagnosticável), não vazamento silencioso.
