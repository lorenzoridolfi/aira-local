# Flint rebrand — porte do aira-squad-mock (desde 07/10)

**Origem:** `aira-squad-mock`, branch `flint-rename`: `a549b85` (logo do DS), `0b8666d` (texto do web)
e `d6b6f2c` (handoff 20, patch `e945cc88` dos e-mails). O merge `ai-squad-admin-v2` na `main` do mock
(15/10) traz commits de 30/09 e fica FORA deste porte.

## Requisitos

- **FLINT-01** — O DS ganha `FlintLogo` (`apps/web/packages/aira-ui/src/components/flint-logo.tsx`); todo uso
  de `AiraLogo` no `apps/web/src` passa a `FlintLogo` (sidebar MVP e demo-febraban, login, convite, reset,
  editor/preview de e-mail, OpenSidebarButton). O favicon e o docs (astro) trocam de logo. `aira-logo.tsx` fica no DS.
- **FLINT-02** — Texto visível do web diz "Flint" onde dizia "Aira"/"AIRA" (título, sidebar, home, toggle de
  execução, workspaces, export de persona/pesquisa, glossário, templates de e-mail do admin/settings).
  Nomes técnicos (`@aira/*`, `aira-squad`, chaves) não mudam.
- **FLINT-03** — E-mails do api-app (convite, boas-vindas, consultor) e reset do api-auth assinam Flint; o logo
  embutido é o PNG novo (`flint-logo.png`, 2.877 bytes) e o servido por URL é `assets/flint-logo-email.png`.
  O `cid` continua `aira-logo` (contrato com o `<img>`).

## Divergências do porte

- O DS na Plataform está em `apps/web/packages/aira-ui` (no mock, `packages/web/aira-ui`).
- `AppSidebar.tsx` do mock = `AppSidebarMVP.tsx` aqui.
- `RunModeToggle`, `HomeView`, `AppLayout`, `index.css`, `aira-squad-mock-data.ts` e `FeatureToggleMatrix.test`
  divergiam: a troca de marca foi aplicada à mão sobre o texto da Plataform.

## Fora

- Banco já semeado guarda os modelos de e-mail antigos: só mudam com reseed ou edição pelo painel.
- `SES_FROM_EMAIL` e domínios não mudam.

## Verificação

- web: 9 arquivos de teste tocados, 282 testes ✅; `tsc --noEmit` ✅.
- api-app: `email-template` + `invitation`, 185 testes ✅. api-auth: `mailer`, 7 testes ✅.
