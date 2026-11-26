# Home sem AI Squads e sem Personas esconde a barra de prompt

**Data:** 21/09/2026 · **Modo:** quick (1 arquivo + teste)
**Origem:** pedido — *"na página `/`, quando o mjv-admin selecionar um tenant
onde `ai_squad` esteja false e Personas também esteja false, deve ocultar o
prompt abaixo de 'Conheça seu público e teste conceitos'."*

## Estado anterior

Sem AI Squads a home vira a órbita das Personas (regra 7). Nela:

| Elemento | Gate antes |
|---|---|
| órbita + título + texto de apoio | sempre |
| botão "Rodar pesquisa" | `personas_sinteticas` |
| barra "Pergunte algo à Aira" | **sempre** |

Com as duas tools revogadas sobrava só a barra como elemento interativo.

## Mudança

`HomeView.tsx`, ramo `!canUseAiSquad`: a barra do rodapé passa a depender de
`canUsePersonas`. O `pb-[140px]` do container — que é a reserva de espaço para
a barra `absolute` — vira condicional junto, senão fica um vão morto empurrando
a órbita para cima do centro.

## Decisão

O chat **não** é tool e não é revogável (regra 4): quem quiser conversar com a
Aira continua tendo "Novo chat" na sidebar. Esconder a barra aqui é decisão de
composição desta tela, não de acesso — nenhuma rota foi fechada.

⚠️ A tela resultante fica só com a órbita e dois textos, sem nenhuma ação. Se a
intenção for oferecer alguma saída nesse estado (um texto explicando que as
tools estão desativadas, por exemplo), isso é escopo novo.

## Alcançabilidade

A regra 6 ("Personas ou AI Squads, sempre uma") impede o estado pelos toggles,
mas só na UI — o backend não valida. O estado chega por três caminhos: override
individual do membro, plano que não inclui nenhuma das duas, e o `tools_enabled`
do cliente visto por um `mjv-*` (quarta leva de
`feature-flags-do-plano-na-lista-de-usuarios`).

## Verificação

- `pnpm --filter web typecheck` — limpo
- `pnpm --filter web test -- src/features/home` — 15 testes, 0 falhas
- Casos novos: "sem AI Squads E sem Personas, a barra some" e "só o AI Squads
  revogado mantém a barra" (o segundo trava o gate na tool certa)
- **Mutação**: trocar `canUsePersonas &&` por `true &&` → o primeiro caso morre
