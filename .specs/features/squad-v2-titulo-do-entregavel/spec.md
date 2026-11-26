# Título do entregável do Ranking de oportunidades — Especificação

> Status: **diagnóstico concluído, correção NÃO aplicada** (aguarda confirmação).
> Escopo desta rodada: rodar a sessão real, capturar entrada e saída de cada
> chamada à LLM num markdown e localizar de onde o nome de markdown pode sair.

## Problem Statement

O entregável da squad **Ranking de oportunidades** (`opportunity-committee`) sai,
em algumas execuções, batizado com o **nome de um markdown do corpus** em vez do
tema da sessão. O sintoma aparece em dois lugares que são, na verdade, **o mesmo
dado**: o H1 do readout e o nome do item na lista/arquivo.

Rastro do dado, ponta a ponta:

```
deliverable_data.titulo            (motor, api-ai-squad)
   ├─ readout HTML  → <title> e <h1>                      ← sintoma 1
   └─ CanvasView.adoptReadoutTitle → renameSquadSession    (PATCH no motor)
        └─ sessions.challenge  → card da biblioteca
        └─ SquadSessionCanvas title → SquadFilesView rootLabel
             └─ "Entregável final.md" → filename = slugify(rootLabel)  ← sintoma 2
```

Ou seja: **um único campo errado (`titulo`) contamina o H1, o nome da sessão na
biblioteca e o nome do arquivo baixado.** Corrigir o `titulo` fecha os dois.

## Goals

- [ ] O `titulo` do entregável nomeia o **tema da sessão**, nunca um arquivo do corpus.
- [x] Existe um markdown com **input e output de cada chamada à LLM** da sessão, com **descrição de cada etapa**.

## Out of Scope

| Item | Motivo |
| --- | --- |
| Rota `GET /squad/sessions/{id}/logs.md` | O botão "Baixar log de auditoria" do front segue inerte; decisão do usuário nesta rodada foi só o arquivo. Exige spec própria (contrato `tests/v2/test_boot.py::ROTAS_V2`). |
| Campo `description` por fase na receita | A descrição da etapa foi derivada do que a receita **já** declara; não houve mudança no corpus. |
| Demais receitas | Só a `opportunity-committee` carrega a cláusula suspeita (ver evidência E-3). |

---

## Evidência coletada

### E-1 — A sessão foi executada de ponta a ponta

Sessão **`e0fbfe7076d8`**, 19/08/2026 06:58, desafio integral do pedido, squad
`opportunity-committee`, provider `azure:gpt-5.4`, corpus de **arquivo**
(`CREW_CORPUS_SOURCE=files`), banco de dev, tenant DEV.

- 450,3 s de parede · 693,2 s de carga de modelo em 24 chamadas
- 7 fases + estruturação em 11 fragmentos + quality gate
- desfecho `done`, com `degraded=true` — *"quality-gate indisponível: entregável não verificado"*

**O título saiu correto nesta execução:** `Ativação de valor no Open Finance`.
As outras 5 sessões com entregável no banco de dev também saíram corretas. **O
defeito NÃO foi reproduzido** — é intermitente.

### E-2 — Nenhum caminho de código escreve o `titulo`

Varredura em `src/v2/engine/deliverable.py`: o `titulo` de topo tem **uma única
origem**, a saída da LLM no fragmento de escalares. Não há fallback, default nem
derivação de nome de arquivo. `_rotulo_do_filename` / `_rotulo_de_fonte`
(que humanizam nome de `.md`) só alimentam `deliverable_data.fontes`, e
`_apply_cluster_legend` só troca `G<n>` pelo nome do cluster.

**Conclusão:** se o título vira nome de markdown, quem escreveu foi o modelo — e
o que o induz é o prompt.

### E-3 — O prompt manda o modelo nomear "a tendência de origem" ⭐

O schema enviado no fragmento `titulo` (capturado literalmente no log da sessão):

```
"titulo": "Título curto e neutro do tema da sessão (4 a 8 palavras).
           Nomeie o assunto ou a tendência de origem; não repita a pergunta literal."
```

Essa cláusula existe **só nesta receita**. As outras seis dizem apenas
"Nomeie o assunto":

| Receita | Cláusula |
| --- | --- |
| `readout-opportunity-committee` | `Nomeie o assunto **ou a tendência de origem**` |
| `readout-decision-council` | `Nomeie o assunto` |
| `readout-ideation-workshop` | `Nomeie o assunto` |
| `readout-structured-debate` | `Nomeie o assunto` |
| `readout-synthetic-focus-group` | `Nomeie o assunto` |
| `readout-concept-ideation-sprint` | `Nomeie o tema` |
| `readout-crisis-committee` | manchete de impacto (outro contrato) |

A cláusula é **herança do `aira-demo-febraban`**, onde a sessão nascia de um card
de tendência. Entrou no repo intacta no commit `8412482b` ("substitui o crew_data
pelo corpus do demo") e já estava assim antes dele.

**Nesta plataforma não existe "tendência de origem".** O que o modelo tem à mão
quando lê essa instrução é o prior focado do fragmento — e ele vem cheio de
referências a arquivo. Contagem das tags no prompt real do fragmento `titulo`
desta sessão (14.295 chars):

| ocorrências | fonte |
| ---: | --- |
| 5 | `setor-financeiro/white-spaces-e-tensoes.md` |
| 4 | `desafio` |
| 3 | `setor-financeiro/comportamento-consumidor-open-finance.md` |
| 1 | `setor-financeiro/estrutura-e-regulacao.md` |
| 1 | `setor-financeiro/custo-e-risco-de-entrega-digital.md` |
| 1 | `setor-financeiro/letramento-financeiro-do-consumidor.md` |
| 1 | `setor-financeiro/monetizacao-pos-consentimento.md` |

E o dossiê `setor-financeiro` tem **seis arquivos cujo título começa em
"Tendências"** — `tendencias-tecnologicas.md`, `-regulatorias.md`,
`-economicas.md`, `-sociais-demograficas.md`, `-geopoliticas.md`,
`-ecologicas.md`. Pedir "a tendência de origem" a um modelo que só enxerga
arquivos chamados "Tendências X" é oferecer o nome do markdown como resposta
válida.

**Força da evidência:** mecanismo identificado e prompt capturado; **falta a
reprodução**. Um título real que o usuário tenha visto fecharia a conta.

---

## User Stories

### P1: Título que nomeia o tema, não o arquivo ⭐ MVP

**User Story**: como quem lê o entregável do Ranking de oportunidades, quero que
o título nomeie o assunto da sessão, para que a biblioteca e o arquivo baixado
não fiquem com o nome de um documento do dossiê.

**Acceptance Criteria**:

1. WHEN o fragmento `titulo` é montado THEN o schema NÃO SHALL pedir "a tendência de origem".
2. WHEN o entregável é gerado THEN `deliverable_data.titulo` NÃO SHALL ser igual (nem contido em) o título de um arquivo de `library/knowledge/dossiers/**`.
3. WHEN o título é adotado pelo front THEN o nome da sessão e o `filename` do "Entregável final.md" SHALL derivar dele — comportamento atual, preservado.

**Correção proposta** (1 linha, `crew_data/library/visual-artifacts/readout-opportunity-committee.context.json`):

```diff
-"titulo": "Título curto e neutro do tema da sessão (4 a 8 palavras). Nomeie o assunto ou a tendência de origem; não repita a pergunta literal.",
+"titulo": "Título curto e neutro do tema da sessão (4 a 8 palavras). Nomeie o assunto em jogo; nunca use o nome de um documento, arquivo ou dossiê como título, e não repita a pergunta literal.",
```

Alinha com as outras seis receitas e fecha a porta pelo lado do impossível, não
do proibido.

**Independent Test**: rodar a sessão e conferir que `titulo` não bate com nenhum
`# Título` de `dossiers/**`. Determinístico só na régua, não na geração — por
isso a régua vira asserção de teste, não inspeção manual.

---

### P2: Log de auditoria com input, output e descrição da etapa ✅ FEITO

**User Story**: como quem investiga o comportamento do motor, quero um markdown
com o prompt literal e a saída crua de cada chamada à LLM, com a descrição do que
cada etapa faz, para diagnosticar sem reconstruir a sessão à mão.

**Acceptance Criteria**:

1. WHEN a sessão roda com `CREW_AUDIT_LOG=1` THEN o motor SHALL gravar `crew_data/logs/{sid}.jsonl` com `system`, `user`, `output`, modelo, duração, slices e métodos por disparo. ✅ (já existia)
2. WHEN o log é exportado THEN o markdown SHALL trazer, sob cada fase, uma descrição derivada da receita: quem trabalha, mecânica, insumo do prompt, saída exigida, teto e a tarefa de cada papel. ✅
3. WHEN o markdown é exportado THEN as etapas que não são fases da receita — estruturação do entregável e quality gate — SHALL ter descrição própria. ✅

**Entrega**: `apps/api-ai-squad/crew_data/logs/e0fbfe7076d8-logs.md`
(960 KB · 42 eventos · gitignorado). Ferramenta em `evidencia/export_logs.py`.

---

## Edge Cases

- WHEN o gate não roda (`degraded`) THEN o entregável sai sem verificação e o título não passa por nenhuma revisão — foi o caso da sessão `e0fbfe7076d8`.
- WHEN o fragmento `titulo` cai no prior completo (sem foco) THEN a exposição a nomes de arquivo aumenta, não diminui.
- WHEN a sessão é retomada (`rerun`) THEN os artefatos voltam do banco sem `contributions`; o `titulo` continua vindo da mesma chamada.

---

## Requirement Traceability

| ID | Requisito | Origem | Onde |
| --- | --- | --- | --- |
| RF-1 | O título nomeia o tema, nunca um arquivo | E-3 | `readout-opportunity-committee.context.json` |
| RF-2 | Markdown com input/output por chamada | pedido | `crew_data/logs/{sid}-logs.md` |
| RF-3 | Descrição por etapa no markdown | pedido | `evidencia/export_logs.py` |
| RN-1 | Sem rota nova e sem mudança de contrato de API | decisão do usuário | — |
