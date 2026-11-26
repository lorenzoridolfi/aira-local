# 048 — Resumo

- `apps/web/src/index.css`: `body.readout-printing #root { display:none }` virou
  `body.readout-printing > *:not(.readout-print-host), body.readout-printing .grecaptcha-badge { display:none !important }`.
- Sem teste unitário (regra de CSS de impressão; jsdom não aplica `@media print`).
- Verificação: manual — Baixar → PDF na tela do entregável; o selo não aparece.

## Complemento — padding de 12px no PDF

- `readout-blocks.tsx`: o miolo do modo print (`.readout-print-body`) ganhou `p-3`
  (12px) — o conteúdo não encosta mais na borda do fundo `bg-background`.
- `index.css` (`@media print`): `box-decoration-break: clone` no miolo, para o
  padding se repetir no topo/pé de cada página A4.
- Testes: `readout-print.test.tsx` e `readout-blocks.test.tsx` passando.

## Complemento — sobreposição nas últimas páginas

- Causa (reproduzida em Chrome headless com o entregável real da sessão
  01a1ef03…): o último `article` da "Deliberação por especialista" (`break-inside:
  avoid`) era empurrado para a página seguinte dentro de um flex column
  (`ReadoutSectionGroup` no modo print), e o Chrome não deslocava o conteúdo
  seguinte — o card saía SOBREPOSTO ao capítulo "Processo". Não era o
  `box-decoration-break: clone` (sem ele, mesma sobreposição).
- Fix: `READOUT_SECTION_GROUP_PRINT` de `flex flex-col gap-6` para `space-y-6`
  (bloco fragmenta certo; mesmo respiro).
- Verificado: PDF re-renderizado, 15 páginas sem sobreposição; testes
  readout-blocks + readout-print 59/59.

## Complemento — sem botão de toggle no PDF

- `ExpandableCard.tsx`: no modo print o círculo do chevron/contador não renderiza
  (o card já sai aberto; não há o que clicar no papel).
- Teste novo em `ExpandableCard.test.tsx` (print: aberto, sem contador, sem svg).
  ExpandableCard + readout-blocks + readout-print: 72/72.
