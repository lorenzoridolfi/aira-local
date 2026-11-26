# 043 — Botão "Atualizar" com o contador da atualização automática

**Página:** `/canvas/library/sessions`. **Continua:** quick 042 (atualiza sozinho a cada 10 s).

## Requisito

- **FILA-23:** o botão SHALL mostrar a contagem até a próxima atualização automática:
  "Atualizar (10)", "(9)", … "(1)". Depois atualiza e volta a "(10)".

## Decisões

- **Sem contagem é só "Atualizar"**: aba oculta, sem cliente ou token, cancelamento em
  observação.
- **Clique manual** recomeça a contagem em 10.
- **Nome acessível estável** (`aria-label="Atualizar"`): o leitor de tela não anuncia cada
  segundo.
- O contador fica num componente próprio (`RefreshButton`), dono do hook: a contagem
  re-renderiza só o botão a cada segundo, não a página.
- `tabular-nums` no número, para o botão não mudar de largura a cada segundo.

## Solução

- `lib/use-auto-refresh.ts`: relógio de 1 s, `secondsLeft` (`null` quando parado) e
  `reset()`. O comportamento da 042 se mantém (dispara a cada 10 s, pausa com a aba oculta,
  sem sobreposição).
- `SquadSessionsActivity.tsx`: `RefreshButton`.

## Verificação

- `lib/use-auto-refresh.test.ts`: 10 testes (os 7 da 042 + contagem, `null` parado, reset).
- Regressão: `SquadSessionsActivity.load` + `.cancel` verdes, 20 no total.
- `tsc --noEmit` limpo.
