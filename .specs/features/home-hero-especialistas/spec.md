# Spec — Home do `web` igual à do `web-mock` (Hero de especialistas + triagem)

## Contexto

Ao logar, `apps/web` e `apps/web-mock` levam ambos à rota `/` (`HomeView`), mas
a tela renderizada é diferente. O usuário quer que o `web` tenha o **mesmo
comportamento pós-login do `web-mock`**.

Escopo confirmado com o usuário: **apenas a tela pós-login (HomeView, modo Idle)**.
Os mecanismos de autenticação (Google SSO, storage de token, login DEV) permanecem
como estão no `web` — fora de escopo.

## Diferença atual (modo Idle da HomeView)

| Elemento | `web` (atual) | `web-mock` (alvo) |
|---|---|---|
| Hero | `HomeHeroOrbit` (órbita animada) | 6 avatares de especialistas (`SPECIALISTS`) com tooltip |
| Título | "Conheça seu público e teste conceitos" + subtítulo | "Especialistas a postos para te ajudar" |
| CTA principal | Botão "Rodar pesquisa" → `/quali/setup` | PromptBar central |
| PromptBar | Fixo no rodapé; `onSubmit={handleSend}` (chat mock local) | Dentro do Hero, centralizado; `onSubmit` → `navigate("/canvas/triage", { state:{prompt, attachments, squadId} })` |
| Slash commands | Não | `slashCommands={SLASH_SQUADS}` (de `MOCK_SQUADS`) + `pickedSquadId` |
| Glow decorativo | Não | Semicírculo radial atrás do card de Espaços |
| Card "Espaços" | `mt-20/24`, `bg-card` | `mt-32`, fundo sólido oklch por tema |

O **modo Chat** (`hasChat`) e o restante da seção "Espaços" são idênticos nos dois
e permanecem inalterados. No `web-mock`, com a PromptBar do Hero navegando para a
triagem, o modo Chat fica inacessível a partir da home (mesmo comportamento será
replicado — `handleSend`/`HOME_MOCK_CHAT` continuam no arquivo, mas ociosos).

## Dependências (todas já existem no `web` — verificado)

- `MOCK_SQUADS` em `src/mocks/aira-squad-mock-data.ts` (exportado no index)
- `PromptBar` suporta `slashCommands` / `slashSelectedId` / `onSlashSelect` e `onSubmit(text, attachments)`
- Rota `canvas/triage` → `TriageView`, que lê `location.state` `{ prompt, attachments, squadId }`
- 6 avatares em `public/assets/experts-aira-squad/webp/avatars/`
- Componente `Avatar`/`AvatarImage`/`AvatarFallback` no `@aira/ui`

Conclusão: nenhuma rota, asset, componente compartilhado ou mock precisa ser criado.

## Requisitos

- **R1** — No modo Idle, o Hero do `web` exibe a fileira dos 6 avatares de
  `SPECIALISTS` (com tooltip por nome) e o título "Especialistas a postos para te
  ajudar", substituindo `HomeHeroOrbit`, o subtítulo e o botão "Rodar pesquisa".
- **R2** — A PromptBar passa a ficar centralizada dentro do Hero (não mais fixa no
  rodapé), com placeholder "Qual desafio vamos trabalhar? Digite / para escolher o
  time".
- **R3** — Ao enviar na PromptBar do Hero, navega para `/canvas/triage` com
  `state: { prompt, attachments, squadId: pickedSquadId ?? undefined }`.
- **R4** — A PromptBar do Hero oferece slash commands de squads (`SLASH_SQUADS`
  derivado de `MOCK_SQUADS`), com seleção controlada por `pickedSquadId`.
- **R5** — Glow decorativo e o estilo do card "Espaços" (`mt-32` + fundo sólido
  por tema) passam a ser iguais aos do `web-mock`.
- **R6** — O modo Chat, a seção "Espaços" (cards, gates, empty/error/loading) e os
  modais de workspace permanecem funcionalmente idênticos ao atual do `web`.
- **R7** — `HomeHeroOrbit.tsx` e `HomeHeroOrbit.css`, agora órfãos, são removidos.
- **R8** — `pnpm --filter web tsc` (typecheck) continua sem novos erros.

## Fora de escopo

- Fluxo/mecanismo de autenticação (Google SSO, tokens, login DEV).
- Comportamento pós-login do `mjv-admin` (redireciona para `/settings/dashboard` —
  já idêntico nos dois; layout de admin da home segue como está).
- Qualquer alteração em `TriageView`, `PromptBar`, rotas ou mocks.
