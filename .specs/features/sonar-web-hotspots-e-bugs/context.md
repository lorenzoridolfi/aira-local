# Context — Decisões do usuário (2026-07-29)

Decisões tomadas antes da spec, para áreas cinzentas onde mais de uma leitura era defensável.

---

## D1 — S6440 (12×): o padrão `useX().loadData()` vira `useX().useData()`

**Área cinzenta:** os 12 achados de `typescript:S6440` ("React Hook is called in function that is
neither a React function component nor a custom React Hook") **não são acidente**. São o padrão
deliberado estabelecido pela spec `padronizar-hooks-fetching`: o hook devolve `{ loadData }` e o
consumidor invoca `useX().loadData()` no corpo do componente. Os hooks (`useState`, `useMemo`,
`useFilteredFetch`) vivem dentro de `loadData`.

**Verificado:** todas as 8 chamadas de consumo são incondicionais, no topo do componente — inclusive
`OperationsPanel.tsx:206`, que desestrutura `loadData` antes de chamar. **Não há bug ativo hoje.**
O risco é futuro: basta um consumidor chamar `loadData()` dentro de um `if` para a ordem dos hooks
quebrar em runtime, e nem o Sonar nem o `eslint-plugin-react-hooks` conseguem avisar enquanto o
nome não começar com `use`.

**Decisão:** renomear `loadData` → `useData`. O eslint e o Sonar reconhecem qualquer função `use*`
como custom hook, então a regra passa a aceitar **e** passa a vigiar as chamadas de verdade.

**Por quê esta e não as outras:**
- *Refatorar eliminando a indireção* resolveria a causa-raiz, mas muda a assinatura de 10 hooks,
  reescreve os testes que mockam `{ loadData: () => state }` e contraria a convenção já estabelecida
  em `padronizar-hooks-fetching`. Escopo desproporcional para uma spec de remediação do Sonar.
- *Won't-fix no painel* custaria zero em código, mas deixaria a fragilidade real sem nenhuma
  proteção automática — e o objetivo aqui é justamente fechar o gate.

**Como aplicar:** rename mecânico em 24 arquivos (10 hooks que definem, 8 consumidores, 6 arquivos
de teste — 4 dos quais mockam `{ loadData: ... }` e quebram se só a produção for renomeada).

---

## D2 — Os 6 bugs em arquivos de teste entram no escopo

**Área cinzenta:** 6 dos 39 bugs estão em `*.test.ts`/`*.test.tsx`. Dá para argumentar que ruído em
teste não merece esforço, ou até excluir testes da análise.

**Decisão:** corrigir os 6.

**Por quê:** são correções de uma linha cada, 4 delas são `CRITICAL` no painel, e
`api.test.ts:23` é bug de verdade — `(name) => name.toLowerCase() === 'content-length' ? null : null`
retorna `null` nos dois ramos, ou seja, o teste **nunca** exercita o caminho em que o header
`content-length` existe. Excluir testes da análise exigiria mexer na configuração do scanner (fora
de `apps/web`) e cegaria o Sonar para problemas reais em teste, como este.

---

## D3 — Hotspots de header HTTP: documentar, não implementar

**Área cinzenta:** parte dos hotspots de segurança de front (CSP `S5728`, HSTS `S5739`,
mixed-content `S5730`, MIME sniffing `S5734`) só se resolve em **headers de resposta**, e quem serve
o front não está neste repositório.

**Fato que motiva a decisão:** a imagem que roda em dev é `httpd:2.4-alpine` servindo o `dist/`
estático, e o Dockerfile dela vive em `s3://devops-aira/devops.zip`, **fora do monorepo**
(ver `project_frontend_deploy_codepipeline_s3_devops` e o aviso no topo de `apps/web/Dockerfile`).

**Decisão:** a spec **registra** o gap e deixa o patch sugerido do `httpd.conf`, mas marca como fora
de `apps/web` — a execução depende do time de DevOps.

**Por quê não as outras:**
- *Entregar o patch do httpd* colocaria a spec prometendo o que este repo não entrega, sem nenhum
  teste automatizado possível aqui.
- *Meta CSP no `index.html`* ficaria dentro do repo, mas `<meta http-equiv>` **não** suporta
  `frame-ancestors` nem HSTS, e uma CSP mal calibrada quebra o dev server do Vite e as fontes do
  Google já referenciadas no `index.html`. Risco de regressão real em troca de cobertura parcial.

---

## Nota de método — o relatório não veio inteiro pela API

Os dois tokens fornecidos são de análise (`sqp_` = project, `sqa_` = global), não *User Token*.
Com eles:

| Endpoint | Resultado |
| --- | --- |
| `/api/issues/search` | ✅ 200 — os 39 bugs vieram completos, com regra e `arquivo:linha` |
| `/api/measures/component` | ✅ 200 — métricas do projeto |
| `/api/qualitygates/project_status` | ✅ 200 — as 6 condições em ERROR |
| `/api/rules/search` | ✅ 200 — as 127 regras de hotspot ativas |
| **`/api/hotspots/search`** | ❌ **403 Insufficient privileges** (todas as variantes, e a API v2 não expõe o recurso na 26.2) |
| `/api/measures/component_tree` | ❌ 403 |

**Consequência:** o total de hotspots (**40**, 0% revisados) é dado do painel, mas a **lista item a
item não foi obtida**. O inventário de hotspots na spec é **inferido** por varredura local dirigida
pelas 127 regras ativas — está marcado como tal, e a T1 é justamente a conciliação com o painel.
Os 39 bugs, ao contrário, são dado direto da API e não dependem de conciliação.

**Validade do código analisado:** a análise é de 2026-07-28 22:49 sobre a branch que o Sonar chama
de `main` (alimentada pelo pipeline, que lê `homolog`). Verificado por `git diff`: `apps/web` é
**idêntico** entre `origin/homolog` e `origin/develop` — os achados valem contra o HEAD atual.
