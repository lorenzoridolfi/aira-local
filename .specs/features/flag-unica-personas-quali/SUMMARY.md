# Flag única para Personas e Pesquisa Quali — Summary

**Branch:** `feat/tools-cliente-workspaces-ai-squad` (terceira entrega na mesma)
**Spec:** `spec.md` · **Tasks:** `tasks.md` · **Decisões:** `context.md`
**Runbook:** `../tools-cliente-workspaces-ai-squad/RUNBOOK.md` — **reescrito**, 🔴 NÃO EXECUTADO
**Data:** 2026-09-18

---

## O que entrou

`personas_sinteticas` e `pesquisa_quali` viraram **uma tool**, `personas_sinteticas`,
rotulada "Personas Sintéticas". Revogada, o grupo inteiro some do sidebar (as duas
sidebars) e `/personas*` **e** `/quali*` ficam inalcançáveis — um guard só cobre
as duas áreas, que é o mesmo recorte do grupo do menu.

## A decisão que estruturou tudo: OR

A ponte de leitura deixou de ser 1-para-1 e virou **agregadora**:

```
'Personas'          ─┐
'Pesquisa Quali'    ─┼─►  personas_sinteticas   (OR dos presentes)
'pesquisa_quali'    ─┤
personas_sinteticas ─┘
```

**Isto inverte a regra da entrega anterior** ("a chave nova vence o legado"). Com
OR, "vencer" não faz sentido: `personas_sinteticas: false` + `pesquisa_quali: true`
tem de dar `true`, senão quem só tinha Quali perderia acesso no deploy. Os testes
que afirmavam a regra antiga foram **reescritos**, não remendados.

## Achados durante a execução

- **`useTenantToolEnabled` é um segundo eixo de gate** que não estava no mapa das
  duas entregas anteriores: lê o `tools_enabled` do **cliente** e governa botões
  dentro do `HomePersonasView` e do `HomeQualiView`, em paralelo ao
  `useCanUseFeature`, que é do **membro**. Só apareceu no levantamento desta.
- **`TenantTokensPanel` misturava os dois eixos numa chave só.** A mesma string
  lia o *contador de consumo* (que segue separado para Personas e Quali) e a
  *flag da tool* (agora unificada). Enquanto era uma chave, unificar a tool
  quebrava o detalhamento do consumo. Separado em `breakdownKey` e `toolKey`.
  Aproveitei para trocar o `?? DEFAULT_TOOLS_ENABLED` por `resolveToolsEnabled`
  ali — sem isso, cliente legado com só a Quali ligada apareceria como desligado.
- **O `tsc -b` pegou 18 pontos**, um deles em produção (o `TenantTokensPanel`).
  Os outros 17 eram fixtures e chaves de teste.
- **`plans.feature_flags` precisou de leitura agregada também**: a allowlist do
  plano é `TEXT[]`, e a área entra se qualquer um dos nomes já usados estiver lá.

## Gates

| Gate | Baseline | Depois |
|---|---|---|
| `apps/web` `pnpm exec tsc -b` | 0 erros | **0 erros** |
| `apps/web` `pnpm test` | 2 falhas pré-existentes (`SquadSessionCard`) | ver nota do fecho |
| `apps/api-app` `pnpm test` | 1707 testes, 0 falhas | **1713 testes, 0 falhas** |

⚠ A suíte do web foi rodada **sozinha**. Na entrega anterior, rodar `tsc -b`/`lint`
em paralelo produziu 47 timeouts que pareciam regressão e não eram.

## O que falta

- [ ] **Executar o runbook** (dev → homolog → prod). O passo 1.1 lista **quem
      ganha acesso** com o OR — levantar esse número antes de deployar.
- [ ] **Tirar as pontes** depois dos três ambientes (passo 5 do runbook).
- [ ] **UAT**: revogar a tool ⇒ o grupo some do menu e as duas áreas voltam para
      `/` com aviso; cliente com só a Quali ligada hoje continua entrando.
- [ ] **MR** com os três commits juntos; o web não pode ir sem o api-app.

## Dívida registrada

- **O plano P perdeu seu diferenciador.** P e M se distinguiam exatamente na
  Quali; com a fusão, os dois ficam com a área ligada. O que colocar no lugar é
  decisão de produto (`context.md`, D-2) e está fora desta entrega.
- **Três mudanças de vocabulário em três entregas.** A ponte carrega hoje quatro
  nomes para a mesma tool. Ela tem data de validade e um passo de remoção
  escrito, mas cada entrega nova antes do backfill a torna mais cara.
