# Cobertura do `apps/web` — Design

**Spec**: [`spec.md`](./spec.md) · **Contexto**: [`context.md`](./context.md) · **Inventário**: [`inventario.md`](./inventario.md)
**Status**: Draft

---

## O que está sendo desenhado

Não há arquitetura de produto aqui — nenhum código de produção muda por padrão (D2/D3 vedam deletar e
excluir; a spec veda refatorar sem justificativa). O que precisa de desenho é **o processo de medição
e os arquétipos de teste**, porque 93 arquivos escritos sem padrão comum viram 93 decisões
independentes, com custo de revisão proporcional.

Três coisas a definir:

1. **O laço de medição** — como saber, ao fim de cada onda, se a premissa de 88% se sustenta
2. **Onde mora o código de apoio** — sem contaminar o denominador
3. **Cinco arquétipos de teste**, um por classe de arquivo do inventário

---

## 1. Laço de medição

```mermaid
graph LR
    A[baseline<br/>56,35% local] --> B[onda N:<br/>escrever testes]
    B --> C[pnpm test:coverage<br/>~80s]
    C --> D{ganho real<br/>÷ gap atacado}
    D -->|≥ 88%| E[próxima onda]
    D -->|< 88%| F[estender inventário<br/>pelo ranking]
    F --> E
    E --> G[merge homolog]
    G --> H[API do sonarlab<br/>confirma o painel]
```

A validação local é o que torna a spec executável: **56,35% local × 56,0% painel**. Cada onda se
verifica em ~80 s sem depender de merge nem do CodeBuild.

⚠️ **A convergência é frágil por construção.** Ela existe porque `coverage.exclude` do
`vitest.config.ts` espelha `sonar.coverage.exclusions` à mão. Nenhuma tarefa mexe em nenhum dos dois
(D3). Se um dia divergirem, o número local deixa de prever o painel e o laço inteiro perde valor.

**Comando de medição** (é o único aceito como prova de onda):

```bash
pnpm -C apps/web test:coverage
```

⛔ **Não acrescentar `--reporter=basic`.** O reporter `basic` não existe mais no vitest 4: a
combinação aborta com `ERR_LOAD_URL` **e sai com código 0** — a suíte não roda e o exit code diz que
deu certo. Já custou uma medição falsa neste repo.

### Cálculo da eficiência, ao fim de cada onda

```
eficiência = (unidades cobertas a mais) ÷ (gap somado dos arquivos atacados)
```

Registrar o valor na tarefa. Abaixo de 88%, estender o inventário pelo ranking do
`inventario.md` — a lista completa tem 481 arquivos, o 94º em diante existe. Sob D3 **não há
compensação por exclusão**.

---

## 2. Onde mora o código de apoio

`src/test/**` já está fora do denominador — nas **duas** configurações (`vitest.config.ts` e
`sonar-project.properties`). É o único lugar onde se pode acrescentar código sem mexer em exclusão
(o que D3 proíbe) e sem afetar a métrica em nenhuma direção.

| Novo módulo | Propósito | Por que compartilhado |
| --- | --- | --- |
| `src/test/fetch.ts` | `jsonResponse()`, `errorResponse()`, `fetchSequence()` | Hoje **cada** teste de hook redefine seu próprio `jsonResponse` — 5 cópias já contadas. Com 93 arquivos vira dezenas. |
| `src/test/providers.tsx` | `renderWithProviders()` — Auth + Tenants + Router | Já existem 4 `renderWith*` locais divergentes (`QualiFormsView`, `CanvasView`, `QualiResearchView`, ...). Convergir evita 90 variantes novas. |
| `src/test/transport.ts` | `FakeWebSocket`, `fakeSocketIo()`, `sseEmitter()` | Os três seams da Onda 2 (§3, arquétipo B). |

⚠️ **Convergir os 4 helpers locais existentes NÃO faz parte desta spec.** Eles funcionam; reescrevê-los
mexe em teste que já passa e arrisca perder ID de baseline (COV-07). Os novos usam
`renderWithProviders`; os antigos ficam como estão.

---

## 3. Os cinco arquétipos

O inventário classifica cada um dos 93 arquivos. A classe determina a técnica — e o custo.

### Arquétipo A — componente vivo **mockado nos consumidores** (32 arquivos)

O caso mais numeroso e o mais mal-entendido. `PromptBar.tsx`, `KnowledgePanel.tsx`,
`EditTenantInfoModal.tsx`, `PlansServicesPanel.tsx` são pesados; os testes de quem os renderiza usam
`vi.mock` e estão **certos** em fazê-lo.

**Regra:** teste **direto e dedicado**, ao lado do componente. Os `vi.mock` dos consumidores
permanecem intactos e passando.

⛔ **Não destravar o mock do consumidor.** Tirar o `vi.mock("@/features/workspaces/components/PromptBar")`
de `HomeView.test.tsx` cobriria o `PromptBar` de raspão, sem asserção sobre o comportamento dele, e
tornaria o teste do `HomeView` lento e frágil. Sobe a métrica, não protege nada — exatamente o que a
spec proíbe nos Edge Cases.

**Mock só das folhas pesadas.** `PromptBar` (361 linhas) não importa Tiptap: importa `SlashEditor`,
que o encapsula. O teste do `PromptBar` mocka `SlashEditor` e exercita o que é dele — anexos, contador
de token, submit, menu de slash. `SlashEditor` (70 un., 39,1%) recebe teste próprio. Precedente de
Tiptap real na suíte: `features/settings/components/email-sends/EmailScenarioEditor.test.tsx`.

### Arquétipo B — hook de transporte (5 arquivos, Onda 2)

Os três hooks a 0% têm **três seams diferentes**. Isso não é detalhe de implementação: define a
técnica de cada um.

| Hook | Seam real | Técnica |
| --- | --- | --- |
| `use-document-sse.ts` | delega a `services/document-sse.service.ts` | `vi.mock` do módulo de serviço; dirigir os callbacks. **O mais barato** — e o serviço já tem teste próprio (`document-sse.service.test.ts`) |
| `use-workspace-websocket.ts` | `new WebSocket(url)` **direto** | `globalThis.WebSocket = FakeWebSocket` (classe em `src/test/transport.ts`) |
| `use-chat-websocket.ts` | `io()` de `socket.io-client` | `vi.mock("socket.io-client")` devolvendo emissor falso |

**Todo teste de transporte cobre quatro caminhos** (AC 2 da Onda 2): abertura · mensagem · erro ·
**cleanup no unmount**. O cleanup é o que mais quebra em produção e o que menos aparece em teste feliz.

⚠️ **Reconexão usa `setTimeout` com backoff** (`RECONNECT_BASE_MS` 1s → `RECONNECT_MAX_MS` 30s).
Testar o backoff exige `vi.useFakeTimers()` — há precedente na suíte (5 arquivos, incl.
`use-knowledge-uploads.test.ts`, vizinho direto). Timer falso e `waitFor` da testing-library se
enroscam: avançar o tempo dentro de `act()` e assertar depois, em vez de esperar por `waitFor` com o
relógio parado.

⚠️ **`renderHook` NÃO reproduz o StrictMode.** Ele invoca o efeito **1×**; `render()` de um componente
sob `<StrictMode>` invoca **2×**. Teste de conexão duplicada / cleanup escrito com `renderHook` passa
contra código bugado. Para o caminho de montagem-desmontagem-remontagem, usar `render()` com o
provider real.

### Arquétipo C — componente vivo sem teste algum (26 arquivos)

O caso convencional: `ForgotPasswordView` (132 un.), `UsageTable` (99), `HomePersonasView` (98),
`SquadCreationChat` (95). Render + interação + asserção sobre o que o usuário vê.

Padrão da casa, já estabelecido e a ser seguido: `globalThis.fetch = vi.fn()` com respostas
encadeadas (**não** há MSW neste repo — não introduzir), `vi.mock` de providers
(`@/providers/AuthProvider`) e de serviços de feature, `toast` de `sonner` mockado.

### Arquétipo D — arquivo parcialmente coberto (30 arquivos)

Já tem teste próprio; falta ramo. `CanvasView.tsx` (65,8%), `MembersList.tsx` (50,3%),
`ReviewAttributesView.tsx` (37,8%), `OperationsPanel.tsx` (29,9%).

**O que sobra é sempre a mesma família:** ramo de erro da request, estado vazio, guarda de permissão,
early-return de `undefined`. Ler o relatório HTML de cobertura do arquivo antes de escrever — o v8
aponta a linha exata; adivinhar o ramo faltante desperdiça o teste.

⚠️ **Ramo defensivo pode ser guarda real, não redundância.** Já aconteceu neste repo: `Expert.kind` é
opcional, e o ternário externo que parecia redundante era a defesa do `undefined`. Antes de assertar
que um ramo é inalcançável, verificar o tipo.

### Arquétipo E — lógica pura (o mais barato por unidade)

`lib/export-research-pdf.ts`: **246 unidades a 16,9%**, 636 linhas, 6 funções exportadas, sem árvore
de componente. Depende só de `@/lib/avatar` e `toast`. Já existe `export-research-pdf.test.ts`
(cobrindo pouco) e o vizinho `export-persona.test.ts` como padrão de asserção sobre HTML gerado.

**É o melhor custo/benefício do inventário inteiro** — atacar cedo, na Onda 6, dá sinal de eficiência
com pouco esforço.

---

## 4. Reuso — o que já existe e não deve ser reinventado

| Ativo | Onde | Como usar |
| --- | --- | --- |
| Setup global (jsdom shims) | `src/test/setup.ts` | `ResizeObserver`, `matchMedia`, `localStorage` já resolvidos. Não replicar por arquivo. |
| Import do jest-dom | `src/test/setup.ts` | ⛔ **Nunca** `@testing-library/jest-dom/vitest` — carrega uma 2ª cópia do vitest e quebra todo snapshot inline **só no CodeBuild**. Usar `/matchers` + `expect.extend`. |
| Mock de fetch | 5 testes de hook | `globalThis.fetch = vi.fn().mockResolvedValueOnce(...)`; extrair para `src/test/fetch.ts` |
| Mock de provider | `vi.mock("@/providers/AuthProvider")` | Padrão vigente; manter |
| Fake timers | 5 arquivos | Precedente estabelecido; ver a armadilha do `waitFor` acima |
| Teste de serviço SSE | `services/document-sse.service.test.ts` | Modelo direto para o hook que o consome |

---

## 5. Riscos do desenho

| Risco | Efeito | Mitigação |
| --- | --- | --- |
| **Eficiência real < 88%** | Escopo cresce de 93 para 101+ arquivos | Medir na Onda 1 antes de seguir; é a maior incerteza da spec |
| Teste sem asserção para subir métrica | Métrica sobe, proteção zero | Vetado nos Edge Cases; revisão por onda |
| Suíte lenta demais | Timeout sob carga vira "flaky" falso | `uptime` antes de acusar; reexecutar com `--testTimeout` elevado. A suíte já roda com `--testTimeout=30000` |
| Perder ID de teste da baseline | COV-07 reprovado | Diff de IDs contra os 1.484 atuais, nunca contagem |
| `new_coverage` (84,8%, verde) regredir | Fecha dívida velha abrindo nova | Conferir a condição no painel pós-merge |
| Arquivo do inventário renomeado desde a análise | Tarefa recria arquivo morto | Reportar divergência, não recriar |

---

## 6. Decisões técnicas

| Decisão | Escolha | Razão |
| --- | --- | --- |
| Ferramenta de mock de rede | `globalThis.fetch = vi.fn()` | Padrão já vigente em toda a suíte. **Não introduzir MSW**: não existe hoje, e trocá-lo no meio de 93 arquivos misturaria dois estilos. |
| Componente pesado | Teste direto, mock preservado no consumidor | Cobre com asserção própria sem degradar teste alheio (arquétipo A) |
| Helpers de teste | `src/test/` | Único diretório fora do denominador nas duas configs, sem tocar em exclusão (D3) |
| Helpers locais existentes | **Não** convergir | Mexer em teste que passa arrisca COV-07 sem ganho de cobertura |
| Ordem das ondas | Por gap decrescente | Onda 1 (1.487 un.) é a maior — mede a premissa de 88% o quanto antes |
| `coverage.thresholds` (P3) | `vitest.config.ts` | Script paralelo divergiria do que o Sonar mede |

---

> Nota: a skill sugere delegar diagramas ao `mermaid-studio`, que **não está instalado** neste
> ambiente — os diagramas acima são mermaid inline. Instalá-lo daria renderização e validação.
