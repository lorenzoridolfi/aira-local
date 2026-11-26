# 031 — "Criar squad" dá 409 no POST /squad/v1/squads

Relato (07/10/2026): `POST /squad/v1/squads` com `slug: "squad-novo-2"` → 409.

## Diagnóstico
- O banco local já tinha `squad-novo` (id 15) e `squad-novo-2` (id 16) no acervo
  compartilhado — o 409 (`slug_taken`) está CORRETO.
- O front trata o 409 tentando o próximo slug: `squad-novo-3` foi criado às 11:42:39 UTC,
  v1 `draft` (AD-21 funcionando). Ou seja, a criação deu certo; o 409 era um passo do laço.
- Causa do ruído: `useCreateSquad` escolhia o 1º candidato só pelos slugs da LOJA da aba,
  que não conhece os squads do banco → todo `squad-novo-N` existente era um 409 certo.

## Correção
`slugsDoAcervo(token)` (`criar-squad-v3.ts`) lê `GET /squad/v1/squads` uma vez antes do
POST; o candidato sai livre na loja + acervo. Melhor esforço (erro → `[]`). O laço de 409
continua como guarda de corrida e para slug ARQUIVADO (a lista não traz arquivados).
