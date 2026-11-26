# Definição de pronto

O portão. Apure quantos portões automáticos existem hoje (comando em `ambiente.md`) —
enquanto a resposta for "nenhum", este é o único.

Nenhum item se pula por a mudança ser pequena: correção pequena é a maioria das correções.

---

## 1 · Escopo

- [ ] Um assunto só; todo arquivo do diff pertence a ele
- [ ] Nada 🔴 foi tocado; o que é 🟡 tem risco explicado e revisão combinada
      (`fronteiras.md`)
- [ ] Nada fora de `apps/web/`

## 2 · Código

Os padrões estão em `padroes.md`; aqui só o que se confere no diff:

- [ ] Nada criado que já existisse em `@aira/ui`, `src/lib/` ou `src/hooks/`
- [ ] Nada copiado de outro arquivo — repetição virou abstração com um dono
- [ ] Contratos: nenhum endpoint ou campo que não esteja no código
- [ ] Dados por `useFetch`/`useMutation`; `fetch()` cru só para SSE ou upload, em
      `services/`
- [ ] Estados de carregando **e** erro tratados; `null` de rede tratado à mão
- [ ] Lista revalida após mutação; `key` é id estável
- [ ] Toda `Promise` com `await` ou `void`
- [ ] Elemento clicável é `<button>`
- [ ] Sem `any`, `@ts-ignore`, `!important`, `Math.random()`
- [ ] Sem CSS global de seletor amplo fora de `@layer`
- [ ] Memoização, se houver, tem motivo declarável

Passe também a lista de revisão de diff em `armadilhas.md`.

## 3 · Texto de interface

Se houver string visível nova ou alterada: skill `aira-ux-writing`.

## 4 · Testes

- [ ] Comportamento novo tem teste; correção de bug tem teste que falharia antes
- [ ] Nenhum `skip` novo, nenhuma assertion removida para passar

## 5 · Verificação

```bash
pnpm --filter web typecheck
pnpm --filter web test
```

- [ ] Ambos passaram limpos, e a saída está colada na resposta

Não use `lint` como prova enquanto o app não tiver ESLint configurado (`ambiente.md`).
E lembre: typecheck verde **não** é prova de tela certa — `strict` está desligado.

**Falhou? Não está pronto.** Conserte, ou relate exatamente o que falhou e pare.

## 6 · Tela

`pnpm --filter web dev`, e confira:

- [ ] caminho feliz, estado vazio e estado de erro
- [ ] sem requisição duplicada (aba Network)
- [ ] **trocar de cliente/tenant mostra o dado certo** — pega a falha mais perigosa
- [ ] tema claro e escuro
- [ ] navegação por teclado

## 7 · Entrega

- [ ] **Commit só com confirmação do usuário** — o padrão é entregar na árvore de
      trabalho e propor a mensagem, no formato `tipo(escopo): descrição no imperativo`
- [ ] Resposta com: o que mudou (sem jargão) · arquivos · saída dos comandos · o que
      conferir na tela · o que ficou de fora

---

## Quando **não** entregar

Pare e explique — a entrega certa passa a ser o bloqueio, não o código:

- teste vermelho sem causa entendida
- a solução exigiu tocar 🔴
- foi preciso inventar endpoint ou campo
- a mudança precisa de `VITE_*` nova (ela também tem que entrar no pipeline)
- o diff virou dois ou mais assuntos
