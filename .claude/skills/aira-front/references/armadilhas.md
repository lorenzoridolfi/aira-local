# Armadilhas — sintoma → causa provável

Padrões de falha que já se repetiram neste código. Use **ao diagnosticar um bug** ou antes
de mexer numa área de risco.

Para ver o estado atual — quais áreas estão custando mais correção agora:

```bash
git log --oneline --grep="^fix" -- apps/web | head -40
git log --oneline --grep="^revert" -- apps/web
```

Se um padrão novo aparecer com frequência nessa lista e não estiver aqui, **acrescente-o**.

---

## Da tela para a causa

| Sintoma relatado | Causa provável | Onde confirmar |
|---|---|---|
| "cliquei e não aconteceu nada" | `Promise` ignorada — erro virou *unhandled rejection* | handler `async` sem `void`/`await` |
| "salvei mas a lista não mudou" | falta revalidar após mutação | `invalidateKey` não incrementa no `onSuccess` |
| "aparece o dado do cliente errado" | escopo de tenant ausente | header de tenant fora da chave de cache do `useFetch` |
| "a tela pisca / carrega duas vezes" | busca fora do `useFetch` | `useEffect` + `fetch` manual (StrictMode dispara duas vezes) |
| "o total não bate com a lista" | contagem e lista por caminhos diferentes | derive o total da própria lista |
| "aparece duplicado" | dedupe por nome ou por objeto | dedupe por **id** |
| "funciona no teste e falha com dado real" | nome de exibição usado como id/slug | o que aparece na tela nunca é o que viaja na URL |
| "quebrou depois de mudar a API" | campo inventado ou renomeado | `strict` desligado não pega `null`; confira o contrato |
| "não consigo usar pelo teclado" | elemento clicável não é `<button>` | `<div onClick>`, `role="button"`, `tabIndex` |
| "sumiu a borda / a cor" | CSS global fora de `@layer` desligou as utilities | `src/index.css` |
| "passa local e quebra no CI" | instância duplicada de Vitest ou lacuna do jsdom | comentários em `src/test/setup.ts` |
| "funciona local e quebra em produção" | `VITE_*` não registrada no pipeline | a config de runtime nasce no CI, não em arquivo versionado |

---

## Os cinco vetores recorrentes

Quase toda correção do histórico cai em um destes. Ao revisar seu próprio diff,
procure-os nesta ordem:

**1 · Assincronismo solto.** O maior grupo, com folga. `Promise` sem `await` nem `void`
falha em silêncio: sem toast, sem log. Prefira `useMutation` a escrever async à mão.

**2 · Estado sem dono único.** Contagem calculada separado da lista, dado duplicado entre
estado e props, cache que desconhece o tenant. Uma verdade, um dono.

**3 · Complexidade acumulada.** Componente que busca, transforma e renderiza; callback
dentro de callback; ternário aninhado. Não se corrige com `// NOSONAR` — extraia.

**4 · Duplicação.** A mesma função em vários arquivos significa a mesma correção várias
vezes, e sempre sobra uma. Ver DRY em `padroes.md`.

**5 · Contorno em vez de padrão.** `fetch()` cru, componente recriado à mão, `!important`,
`any`, `@ts-ignore`. Cada um economiza minutos e custa horas depois.

---

## Antes de entregar: releia o diff procurando

- [ ] `async` em handler sem `void` ou `await`
- [ ] `fetch(` fora de `services/`
- [ ] `key={index}`
- [ ] `<div onClick>` ou `role="button"`
- [ ] dado de rede usado sem tratar `null`
- [ ] contagem derivada por caminho próprio
- [ ] nome de exibição usado como id
- [ ] chamada escopada por tenant sem o header
- [ ] lógica ou classes copiadas de outro arquivo
- [ ] lista que não revalida após mutação
- [ ] `any`, `@ts-ignore`, `!important`, `Math.random()`
- [ ] arquivos no diff sem relação com o assunto
