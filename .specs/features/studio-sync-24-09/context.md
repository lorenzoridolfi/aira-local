# Decisões — sync do Studio com o snapshot de 24/09

## D-1 — A sugestão pelo motor é a DESTA casa; as 3 do mock não entram

**Origem:** usuário, 24/09/2026.

O mock traz `plan/propose-motor.ts`, `propose-motor.test.ts` e `plan/use-propor-squad.ts`:
um `POST /squad/studio/propose` que devolve a proposta INTEIRA (processo + elenco +
entregável) já conferida contra o corpus, com `comReserva` caindo no stub quando falha.

Três fatos apurados antes da decisão:

1. **A rota não existe na Plataforma.** `grep` por `studio/propose`/`studio_compose` em
   `apps/api-ai-squad/src/` → vazio. O que existe é `PUT /studio/squads/{slug}` e
   `POST /studio/squads/{slug}/suggest-experts`.
2. **O mock não tem `api-ai-squad`.** Seu `apps/` é api-app, api-auth, api-gateway,
   api-personas, docs, web. A rota que o front dele espera não existe em repositório
   nenhum alcançável.
3. **`comReserva` engole o erro** (`catch { /* segue para a reserva */ }`). Somado a (1):
   o botão diria "motor", o usuário receberia casamento por palavras-chave, e o 404 nunca
   apareceria.

Por isso os 3 ficam de fora, e a implementação desta casa
(`plan/propor-do-motor.ts` + `lib/propor-context.ts` + `lib/ProporDoMotorProvider.tsx`)
permanece. **Custo aceito:** o `studio/` segue divergindo do mock nesse ponto, e o próximo
sync reencontra a colisão.

⚠ **Armadilha de nome:** o mock tem `plan/use-propor-squad.ts::useProporSquad` e a
Plataforma tem `lib/propor-context.ts::useProporSquad`. Mesmo nome, módulos e semânticas
diferentes. Um import errado compila e troca a feature inteira em silêncio.

## D-2 — Escopo: só o `studio/` + o mínimo que ele importa

**Origem:** usuário, 24/09/2026.

Os 51 arquivos fora do `studio/` são outra feature (camada do cliente) e incluem 7 em
`packages/aira-ui`, que `fronteiras.md` marca 🔴. Medido: **o delta do `studio/` não usa as
props novas do DS** (`action`, `revealAction`) — elas só aparecem fora dele. Nenhum arquivo
do design system foi tocado.

"O mínimo" acabou sendo **6 arquivos de fora**, e a lista cresceu durante a execução porque
minha primeira medição checou existência de MÓDULO e não de SÍMBOLO:

| Arquivo | Por que foi necessário |
|---|---|
| `features/aira-squad/types.ts` | `SquadsTab` precisa de `"squad-client"` (+3 linhas) |
| `features/aira-squad/library/library-nav.ts` | `MJV_TABS` |
| `components/shared/TenantSwitcher.tsx` | prop `semClienteVisivel` ("Visão geral") |
| `features/aira-squad/components/AgentCard.tsx` | o botão `Editar conteúdo` mudou para cá — 11 testes do `ComposeView` dependem |
| `AgentCard.test.tsx`, `AgentsExplorer.test.tsx` | acompanham o `AgentCard` |

Os quatro primeiros entraram por merge de três pontos; `AgentCard.tsx` e os dois testes
estavam **idênticos à base** na Plataforma (zero divergência local) e entraram inteiros.

### Uma exceção dentro da exceção, no `TenantSwitcher`

O `tenantScopedFallback` da Plataforma nunca teve as regras de `/canvas/`. Entrou **só** a
do studio (`/canvas/studio/squads/[^/]+`); a genérica de `/canvas/:sessionId` ficou de
fora, porque acrescentá-la mudaria a navegação da sala — fora do escopo.

## D-3 — `somenteResumo` à mão; `entregavelDesenhado` fica para depois

**Origem:** usuário, 24/09/2026 (duas decisões, na mesma linha).

O `SquadExplorerModal` do mock tem +484/−182, quase tudo personalização do cliente. Em vez
de portá-lo, a prop `somenteResumo` foi acrescentada à mão (6 pontos, ~10 linhas): ela
esconde a lateral de agentes e torna `onAbrirAgente` opcional, para a ficha embutida no
estúdio ser só leitura.

`entregavelDesenhado` **não entrou**. Ela pendura um diálogo no card do TEMPLATE, e esse
card não existe no `SquadExplorerModal` da Plataforma (zero ocorrências de `template`).
Portar só a prop deixaria código morto; portar a seção é trazer outra feature. Não é
regressão — a affordância nunca existiu aqui. O `DeliverableSummary` que o `ComposeView`
montava para ela saiu junto, com o porquê no lugar.

**Custo aceito:** `SquadExplorerModal.tsx` passa a ter divergência local, que o próximo
sync reencontra.

## O que este sync ensinou sobre o método

**A base do merge estava em CRLF.** O mock normalizou fim de linha entre `a83b6ac` e
`HEAD` (provavelmente no `1a573ac chore: a develop do Mac entra de novo`). Com a base em
CRLF e os dois lados em LF, o merge de três pontos vê TODA linha mudando nos dois lados —
produzindo conflitos falsos e merges em que não se pode confiar. **Normalize a base antes
de mergear.**

**Quatro das 13 "divergências locais" eram só fim de linha** (`phase-module.ts`/`.test.ts`,
`capacidade.ts`, `aplicar-proposta.ts`): conteúdo idêntico. Logo, a lista de "7 divergências
locais" da spec `studio-sync-23-09` **está desatualizada** e não deve ser reusada sem
remedir.

**Fechamento de imports por existência de arquivo não basta.** Verificar "o módulo existe?"
deixou passar 8 erros de tipo — o que faltava era símbolo (`SquadsTab` sem `squad-client`)
e prop (`semClienteVisivel`, `somenteResumo`, `entregavelDesenhado`). A spec de 23/09 já
avisava disso ("símbolos ausentes em módulo existente", "componentes a quem o studio passa
props novas") e eu repeti o erro.

**Regex multilinha em porte é armadilha.** Um `re.sub` com `re.S` para remover um bloco de
comentário casou um comentário anterior homônimo e apagou **943 linhas** do `ComposeView`.
O `tsc` pegou de imediato. A segunda tentativa, linha a linha, ainda deixou um `/*` sem
fechamento — só apareceu ao conferir o balanceamento (`/*` = `*/` = 120). **Prefira
remoção linha a linha e confira o balanceamento.**
