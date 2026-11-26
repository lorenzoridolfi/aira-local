# Quick Task 003: Fix QualiCard — clicar "Apagar" abre detalhes + modal

**Date:** 2026-06-24
**Status:** Done

## Description

Ao clicar em "Apagar" no dropdown do QualiCard, o sistema abria a página de detalhes E o modal de confirmação ao mesmo tempo.

## Root Cause

O `DropdownMenuContent` do Radix UI renderiza em um Portal. No React 17+, eventos de portais ainda borbulham pela árvore de componentes React. O click no `DropdownMenuItem` subia pela árvore React até o `<Card onClick={openResult}>`, disparando a navegação simultaneamente ao `onSelect` que abria o modal.

## Files Changed

- `apps/web/src/features/research/components/QualiCard.tsx` — adicionado `onClick={(e) => e.stopPropagation()}` no `DropdownMenuItem` de "Apagar"

## Verification

- [x] 9 testes passando (vitest run QualiCard.test.tsx)
- [x] Incluindo: "clicar em Apagar abre o modal e não chama onDelete ainda"
- [ ] Validar manualmente em /quali: dropdown → Apagar → apenas o modal abre

## Commit

`pending`
