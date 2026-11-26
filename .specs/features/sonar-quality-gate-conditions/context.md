# Context — Decisões do usuário (2026-07-29)

Decisões tomadas antes da spec, nas áreas em que mais de uma leitura era defensável.
Todas foram feitas **depois** de o levantamento abaixo estar na mesa — nenhuma é palpite.

---

## O que motivou o pedido, e o que o levantamento mostrou

O pedido veio de um print da tela de *Quality Gate → Conditions*, com a instrução
"considere que todos sejam atendidos". O print mostra **8 condições**, sob o título
*Conditions on New Code*.

Consulta a `/api/qualitygates/show` (gate `Sonar way (legacy)`, o **default** da instância,
e o gate efetivamente aplicado ao projeto por `/api/qualitygates/get_by_project`):

> O gate tem **16 condições** — as 8 do print sobre *New Code* **e as mesmas 8 sobre
> _Overall Code_**, que ficaram fora do enquadramento.

Isso não é detalhe de forma: as 8 de New Code incidem sobre **277 linhas**; as 8 de Overall
incidem sobre **93 321**. Tratá-las como um bloco só seria prometer meses de trabalho sob a
aparência de um pedido de dois dias.

---

## D1 — Escopo: onda 1 = New Code + os ganhos baratos do Overall

**Área cinzenta:** "todos sejam atendidos" pode significar as 8 do print, ou o gate inteiro.

**Decisão:** entrega **faseada**. Esta spec é a **onda 1**: fecha as 4 condições de New Code que
reprovam, sobe o `lcov` (cobertura relatada 0% → ~41%), mata o único achado que segura o
*Reliability Rating* em D, e ataca a duplicação onde ela está concentrada. A **onda 2** — spec
própria — pega os ~450 issues restantes e a subida de 41% para 80% de cobertura.

**Por quê não as outras:**
- *Só as 8 do print* seria literal ao pedido e caberia em 1–2 dias, mas deixaria o painel
  vermelho e — como se descobriu depois — **o deploy do front travado**.
- *Gate inteiro verde de uma vez* são 458 issues a zerar, ~6–8 mil linhas a cobrir com teste,
  20%→3% de duplicação e 28 hotspots a classificar, com **duas condições dependendo de acesso
  que hoje não temos**. Ordem de semanas a meses num único lote, sem nada entregue no meio.

---

## D2 — Duplicação: excluir os mocks e remover o fork congelado

**Área cinzenta:** 20,0% de duplicação (22 099 linhas) soa como refatoração estrutural ampla.
Não é o que o dado mostra.

**Fato que motiva a decisão** (`/api/measures/component_tree`, por diretório):

| Diretório | Linhas duplicadas | % | ncloc |
| --- | ---: | ---: | ---: |
| `src/mocks` | 8 378 | 66,9% | 11 932 |
| `src/features/aira-squad` | 6 215 | 27,3% | 18 609 |
| `src/features/aira-squad-legacy` | 5 944 | 34,8% | 13 817 |
| **subtotal** | **20 537** | | |
| resto do projeto | 1 562 | | |

**93% da duplicação** está em `src/mocks` e no par `aira-squad` / `aira-squad-legacy`. E os
pares de clone são espelhos exatos, arquivo a arquivo:

```
507  src/features/aira-squad/components/DeliverableWorkshopPanel.tsx
507  src/features/aira-squad-legacy/components/DeliverableWorkshopPanel.tsx
480  src/features/aira-squad/lib/readout-markdown.ts
480  src/features/aira-squad-legacy/lib/readout-markdown.ts
387  src/features/aira-squad/components/ExpertsExplorerPanel.tsx
387  src/features/aira-squad-legacy/components/ExpertsExplorerPanel.tsx
```

**Decisão:** `sonar.cpd.exclusions` para `src/mocks/**` (fixture de dado é duplicada por
natureza — não é dívida de projeto) e **remoção de fato** de `aira-squad-legacy` e
`home-legacy`, que são código morto.

**Prova de que são código morto** (grafo de produção, não `knip`):
- `src/App.tsx` importa **apenas** de `features/aira-squad`; nunca de `aira-squad-legacy` nem
  de `home-legacy`.
- `aira-squad-legacy` é referenciado por **um único** arquivo fora da própria pasta:
  `features/home-legacy/HomeView.tsx` (import de `listSquadTeams`).
- `home-legacy` não é referenciado por ninguém fora da própria pasta.
- Logo os dois formam uma **ilha fechada**, alcançável só pelos próprios testes.

⚠️ **`knip` não serve de prova aqui.** Ele trata arquivos de teste como entrypoint, então
reporta `aira-squad-legacy` como "usado" — usado pelos seus próprios testes. Rodado nesta
sessão: lista 24 arquivos órfãos e **nenhuma** das duas pastas.

**Por quê não as outras:**
- *Só excluir mocks e deduplicar de verdade o par aira-squad* manteria vivo um fork congelado
  de 13 817 linhas e exigiria extrair código comum entre duas features — refatoração real, com
  risco real de regressão, para preservar código que ninguém executa.
- *Nenhuma exclusão, só refatoração* deixaria o número honesto ponta a ponta, mas gastaria o
  esforço em `src/mocks`, onde "duplicação" entre fixtures de persona é o formato esperado do
  dado, não um defeito.

---

## D3 — O bloqueio do deploy: `qualitygate.wait` sai agora e volta no fim da onda 2

**Descoberta que forçou a decisão:** o `sonar-scanner` roda **dentro do buildspec do CodeBuild
`FRONTEND`**, com `-Dsonar.qualitygate.wait=true`. Com o gate em ERROR, o scanner sai com
código 1 e derruba a fase `BUILD` — **antes** do `pnpm run build`. Os últimos builds:

```
FRONTEND  2026-07-29 13:25  FAILED  (BUILD, POST_BUILD)
FRONTEND  2026-07-29 13:20  FAILED  (BUILD, POST_BUILD)
FRONTEND  2026-07-28 19:46  FAILED  (BUILD, POST_BUILD)
```

```
ERROR: QUALITY GATE STATUS: FAILED - View details on .../dashboard?id=Aira-Platform-Dev-Frontend
Phase complete: BUILD State: FAILED
... Message: Error while executing command: cp -a dist $CODEBUILD_SRC_DIR_devops
```

O `cp -a dist` falha em seguida porque o `dist/` nunca chegou a existir. **O front não está
deployando**, e a causa é o gate. Isso também **encerra o chamado** "pipeline FRONTEND parou de
disparar após 13/07" registrado em `STATE.md` (`I-FRONT-01`/`B-FRONT-01`): ele dispara — falha.

**Decisão:** remover `-Dsonar.qualitygate.wait=true` do buildspec na onda 1 e **reintroduzir a
flag como última tarefa da onda 2**. Entre uma coisa e outra, o scanner segue publicando a
análise: o gate vira placar visível, não portão.

**Risco assumido, declarado:** sem a flag, nada impede uma regressão de entrar. A mitigação é a
onda 2 ser curta o bastante para a janela não virar permanente, e o `new_*` do gate continuar
sendo lido a cada análise.

**Por quê não as outras:**
- *Manter o bloqueio* colocaria a onda 2 inteira (41%→80% de cobertura) no caminho crítico de
  **qualquer** entrega de front — semanas sem deploy para dev.
- *Apontar o projeto para um gate mais frouxo* (`Sonar way`, ou o gate `Teste`) desbloquearia
  sem tocar no buildspec e ainda travaria código novo — mas exige permissão de administração no
  Sonar, **a mesma que hoje falta** para classificar hotspots. Trocar uma dependência externa
  por outra idêntica não é ganho.

---

## D4 — Herdado da spec anterior: os falsos positivos permanecem falsos positivos

Reaproveitados de `.specs/features/sonar-web-hotspots-e-bugs/`, verificados linha a linha lá e
**reconfirmados** contra o inventário atual:

- **`css:S4662` (3×)** — `@reference` e `@source` são at-rules legítimas do **Tailwind v4**; o
  parser CSS do Sonar não as conhece. São **3 dos 4 bugs abertos**. Suprimir no painel, não
  mexer no CSS.
- **`typescript:S2068` (5×, probabilidade HIGH)** — nenhum é senha embutida: são rótulo de erro
  de força de senha (`lib/password-strength.ts:30`), **textos de UI em português**
  (`lib/ui/copy.ts:55-56`) e `password: 'x'` de teste.
- **`typescript:S1523` (1×)** — é o **inverso** do risco: a string `javascript:` em
  `minimal-tiptap/utils.ts:70` está na lista `blockedProtocols`. É a checagem que bloqueia o
  protocolo.

**Não classificar hotspot por severidade sem ler o código** — a probabilidade HIGH do `S2068`
aponta, aqui, cinco não-problemas.

---

## Nota de método — o que foi medido nesta sessão, e não inferido

| Afirmação | Como foi obtida |
| --- | --- |
| Gate tem 16 condições, não 8 | `/api/qualitygates/show?name=Sonar way (legacy)` |
| Valores atuais das 16 | `/api/qualitygates/project_status` (análise de 2026-07-29 16:29) |
| Os 14 achados de New Code | `/api/issues/search?inNewCodePeriod=true&resolved=false` |
| 90 HIGH / 368 MEDIUM por regra | `/api/issues/search` com facet `rules` e **`resolved=false`** |
| 28 hotspots, item a item | `/api/hotspots/search` — exigiu o *User Token* (`squ_`) |
| Duplicação por diretório e por arquivo | `/api/measures/component_tree` |
| **Cobertura real de 41,2%** | `vitest run --coverage` rodado localmente nesta sessão |
| Scanner e suas flags | `aws codebuild batch-get-projects --names FRONTEND` |
| Deploy travado pelo gate | `aws logs get-log-events` do build `7c3bbd4f` |

⚠️ **`/api/issues/search` sem `resolved=false` conta os já resolvidos.** Sem o filtro, os
números vêm 94 HIGH / 396 MEDIUM / 39 bugs — e batem com o retrato **de antes** da MR !246,
dando a impressão de que nada foi corrigido. Com o filtro: 90 / 368 / 4.
