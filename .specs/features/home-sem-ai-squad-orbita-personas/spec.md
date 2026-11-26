# Home sem AI Squads: a órbita das Personas

**Status:** implementado em 21/09/2026 (T1–T6), não commitado
**Escopo:** `apps/web` (front). Nenhuma mudança de backend.
**Origem:** port do `aira-squad-mock` (`apps/web/src/features/home/`), regra 7 de
`feature-flags-tools.md` — que já está escrita no repo mas **não implementada**
no `apps/web`.

## Problema

Hoje, com a tool **AI Squads** revogada, a home do `apps/web` continua sendo a
dos especialistas: mantém os 6 avatares, o título "Especialistas a postos para
te ajudar" e o `PromptBar` **desabilitado** com o aviso "AI Squads desativados
pelo admin". O cliente sem squad fica olhando para a ferramenta que não tem.

O `aira-squad-mock` já resolve isso (regra 7): sem AI Squads a home vira a das
Personas Sintéticas — a órbita de avatares (`HomeHeroOrbit`, o hero até 13/07),
com o convite "Rodar pesquisa" e uma barra no rodapé que conversa com a Aira.

## Requisitos

| ID | Requisito |
|---|---|
| **R1** | Com `ai_squad` **false**, a home renderiza a órbita das Personas: `HomeHeroOrbit` de fundo, título "Conheça seu público e teste conceitos", apoio "Seja preditivo e acelere a tomada de decisões com base em evidências." |
| **R2** | Com `ai_squad` **true**, a home segue exatamente como hoje (especialistas + barra da triagem). Nada muda nesse caminho. |
| **R3** | O botão "Rodar pesquisa" só aparece quando `personas_sinteticas` é **true**; ele navega para `/quali/setup`. Com Personas revogada, a órbita, o título e o apoio continuam — só o botão some. |
| **R4** | Sem AI Squads, o `PromptBar` fica no rodapé com o placeholder "Pergunte algo à Aira" e **habilitado**: o envio abre `/chat` com `state.initialPrompt` (e os anexos). Sem `RunModeToggle` e sem o menu "/" de squads — os dois são do squad. |
| **R5** | Sem AI Squads, nada da home do squad sobra: os 6 avatares de especialistas, o título deles, o aviso `COPY.revoked.aiSquad` e as sugestões de desafio do perfil `demo-febraban` não são renderizados. |
| **R6** | A órbita é decorativa: `aria-hidden`, avatares gerados por seed (`generateAvatar`), nenhuma pessoa real. |
| **R7** | O token de marca `--brand-spark` (fúcsia do asterisco do logo) passa a existir no preset de tokens do `apps/web`, nos dois modes, exposto como `--color-brand-spark` (classe `text-brand-spark`). |

### Fora de escopo

- A sidebar: o grupo AI Squads já some por flag (`AppSidebar`), nada a fazer.
- O backend e a regra 6 ("Personas ou AI Squads, sempre uma") — segue só na UI.
- O `/chat` em si: a rota já existe e já lê `initialPrompt`. Anexos são enviados
  no `state` por paridade com o mock, mas o `ChatView` hoje só lê o prompt.

## Decisões

1. **Barra no rodapé, não barra desabilitada** (escolha do usuário, 21/09). O
   caminho atual — barra travada + motivo — some. A entrada de conversa da home
   sem squad é a Aira, pelo `/chat`.
2. **R3 é mais estrito que o mock.** No mock o botão é incondicional; aqui ele
   depende de `personas_sinteticas`. Pela regra 6 as duas tools nunca caem
   juntas no nível do cliente, mas o override individual do membro pode deixar,
   e nesse caso o botão levaria a uma rota que o `RequireFeature` rejeita.
3. **`useCanUseFeature`** (flag do usuário) nas duas leituras, como a home já
   faz — e não `useTenantToolEnabled`, que é o que as homes de Personas e Quali
   usam. Mantém a home coerente consigo mesma e com a sidebar.

## Arquivos

| Arquivo | O quê |
|---|---|
| `apps/web/packages/aira-design-tokens/tailwind-preset.css` | + `--brand-spark` (light, dark, `@theme`) |
| `apps/web/src/features/home/components/HomeHeroOrbit.tsx` | novo — port do mock |
| `apps/web/src/features/home/components/HomeHeroOrbit.css` | novo — port do mock |
| `apps/web/src/features/home/HomeView.tsx` | ramo `!canUseAiSquad` |
| `apps/web/src/features/home/HomeView.test.tsx` | mock de flag por chave + testes do ramo novo |
| `feature-flags-tools.md` | regra 7 deixa de ser só desenho |

## Verificação

- `pnpm --filter web test -- src/features/home` verde, com os casos:
  órbita presente sem squad (R1); home dos especialistas intacta com squad (R2);
  "Rodar pesquisa" → `/quali/setup` só com Personas ligada, ausente com ela
  desligada (R3); envio → `/chat` com `initialPrompt` e sem o seletor de modo
  (R4); sem avatares de especialista, sem `COPY.revoked.aiSquad`, sem desafios
  do febraban (R5).
- `pnpm --filter web exec tsc -b` sem erro **novo** (o gate do pipeline roda
  `tsc -b`, não `--noEmit`).
- `pnpm --filter web lint` sem erro novo.
