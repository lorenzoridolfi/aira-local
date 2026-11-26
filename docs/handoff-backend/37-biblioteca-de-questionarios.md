# 37. Biblioteca de questionários: a develop tirou, o front do PC ainda usa

23/10/2026. Levantamento contra a `flint-squad-completo` em `bf8d99512` (develop `311f33675`)
e a `ai-squad-admin` do PC em `a3ef28eaa`. Só leitura.

Caminhos do serviço relativos a `apps/api-personas-sinteticas-quali/`; do front, a
`apps/web/src/features/`.

## 1. O conflito

Os dois lados resolveram o reaproveitamento de questionário da pesquisa quali de jeitos
opostos.

| | PC (`ai-squad-admin`) | develop |
|---|---|---|
| Onde o questionário salvo mora | tabela `personas.questionarios_salvos`, com nome | coluna `entrevistas.questionario` (JSONB), na própria pesquisa |
| Rota | `GET/POST /personas/questionarios` (`adapters/http/routes/questionarios_salvos.py:25`) | não existe |
| Migrations | `u1n2i3d4e5f6_create_questionarios_salvos` | a mesma `u1n2i3d4e5f6`, depois `v2o3q4r5s6t7_add_questionario_to_entrevistas` e `w3p4q5r6s7t8_drop_questionarios_salvos` |
| Front | `research/services/questionarios-api.ts:21-40` lista e grava por nome (`QuestionarioJaExiste` sem `substituir`) | o setup lista o questionário das outras pesquisas do tenant |

A develop decidiu em 13/10 (`ddb7b5b17`, "remove saved questionaries and
questionarios_salvos table"), com esta justificativa na `w3p4q5r6s7t8`: o reaproveitamento
passa a vir de `entrevistas.questionario`, e "a biblioteca com nome saiu da aplicação".

## 2. O que fazer no porte

**Não recriar a rota nem a tabela.** A decisão da develop é posterior e apagou os dados. O
front do PC é que precisa ser adaptado:

1. `research/services/questionarios-api.ts` deixa de chamar `/personas/questionarios`.
2. A escolha de questionário reaproveitado lê o questionário das pesquisas do tenant, como o
   setup da develop já faz (`v2o3q4r5s6t7`: `questionario` na forma
   `[{titulo_bloco, perguntas}]`, a mesma de `questionarios_salvos.blocos`, e `grupo_id` do
   setup).
3. A tela que dava nome ao questionário salvo perde o nome, ou passa a usar o nome da pesquisa
   de origem.

Se o produto quiser a biblioteca com nome de volta, é decisão nova, com migration nova depois
de `w3p4q5r6s7t8`, e não o porte da `u1n2i3d4e5f6` do PC.

## 3. Cuidado com a cadeia de migrations do PC

No PC a `add_tags_to_entrevistas` (`t0m1h2c3d4e5`) desce de `s9l0g1b2c3d4` em vez de
`q7j8e9f0a1b2`, como na develop, e divide a revision com outra migration que não vem para cá. Portar qualquer migration desse trecho exige refazer as
revisions sobre a cadeia da develop.
