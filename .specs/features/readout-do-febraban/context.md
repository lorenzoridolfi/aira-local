# Decisões do usuário — readout do febraban no apps/web

Capturadas em 2026-08-18, antes da spec fechar. As três mudavam materialmente o
escopo, porque o port não é simétrico.

## D-01 — As 3 receitas mortas saem do web

**Decisão:** remover, como no febraban (`9a625df`, −1438 linhas).

Saem `DecisionCouncilReadout`, `StructuredDebateReadout`, `FocusGroupReadout`,
`readouts-other.test.tsx`, os 3 conversores de `readout-markdown.ts`, os
type-guards, os `DeliverableKind` e os tipos de `squad-engine.ts`.

**Por quê:** é código morto medido, não suposto. O `apps/web` roda o motor v2
(`SQUAD_RUN_BASE = "/squad/v2"`), e o v2 é o motor do febraban — que não produz
nenhuma dessas três formas. Manter as três também custaria trabalho ativo: elas
consomem as APIs antigas de `readout-blocks`, então teriam de ser adaptadas ao
desenho novo ou congeladas numa cópia paralela dos blocos.

**Como aplicar:** a poda é R-14. Antes de apagar, confirmar que nenhuma sessão
gravada no banco de dev tem `deliverable_data` com `veredito`+`mapa_posicoes`,
`tese`+`debate` ou `mapa_convergencia`+`stakeholders` — se tiver, ela cai no
`EmptyReadout` depois desta poda, e isso precisa ser dito no UAT.

## D-02 — A degradação sai de toda a UI

**Decisão:** remover totalmente, como no febraban (`e4c3c38` + `549aa9a`).

Saem `DegradedBanner`, as props `degraded`/`panelOk`/`panelTotal` do
`DeliverableReadout` e a marca no histórico de versões.

**Por quê:** é o estado final do demo, e a degradação vinha chamando de
"reprovação no quality-gate" o que muitas vezes era só estruturação incompleta
— o banner mentia sobre a causa. Os campos `degraded` e `degraded_reason`
continuam no `SquadDeliverable`: o dado não some, some o aviso ao leitor.

**Como aplicar:** é R-15. `SquadFilesView.test.tsx` também cita `degraded` —
verificar se é a mesma superfície ou a lista de arquivos (superfície distinta,
fora do escopo) antes de mexer.

## D-03 — SourceChips entra com a rota real

**Decisão:** portar o front **e** criar `GET /squad/v2/knowledge/{dossie}/{arquivo}`
no `apps/api-ai-squad`.

**Por quê:** evita repetir o caso do "Baixar log de auditoria", entregue inerte
na onda da biblioteca porque `/squad/sessions/{id}/logs.md` não existia. Aqui o
custo é baixo e conhecido: `read_slice_for_reader` **já existe** em
`src/v2/engine/dossier.py:236`, com a guarda de travessia de caminho embutida, e
`crew_data/library/knowledge/dossiers/setor-financeiro/` está no repo. Falta só
a rota — o equivalente de `backend/routes/knowledge.py` do demo, ~40 linhas.

**Como aplicar:** é R-12/R-13. Duas MRs, dois repos do mesmo monorepo. A do
backend deve subir primeiro (ou junto), nunca depois. E o cliente usa `apiFetch`
com token, não o `engineFetch` aberto do demo — `/squad/*` já está exposto sem
auth pelo ALB, e esta rota lê arquivo do disco do servidor.
