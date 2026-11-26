# Spec — Briefing gera atributos via IA (Fase 1 do v3)

> Status: **aguardando aprovação** (não iniciar Execute sem confirmação)
> Página alvo: `http://localhost:5173/personas/briefing`
> Tamanho: **Large** (backend + frontend, multi-componente)
> Data: 2026-06-25

## 1. Problema

Na página `/personas/briefing`, ao preencher os campos do briefing e clicar em **Continuar**,
o sistema **deveria gerar os atributos** (comportamentais + demográficos) a partir desses
campos. Hoje isso **não acontece**: a tela de atributos (`AttributesStep`) é populada com
dados **estáticos de mock** (`MOCK_ATTRIBUTES` / `MOCK_B2B_ATTRIBUTES`), independentemente
do que o usuário digitou. O briefing não influencia em nada os atributos exibidos.

### Evidência (as-is)

- `apps/web/src/features/review/ReviewAttributesView.tsx:8` importa `MOCK_ATTRIBUTES`.
- `:75` → `useState<AttributeChip[]>(MOCK_ATTRIBUTES)` (default mock).
- `:134` `handleBriefingContinue()` apenas cria o grupo localmente e troca de step —
  **nenhuma chamada de API** para gerar atributos.
- `apps/web/src/features/synthetic-users/services/personas-api.ts:142` já existe
  `gerarAtributos()`, mas **nunca é chamado** e seu tipo `AtributosPayload` (`:26-30`)
  está incompleto (só `quantidade`, `instrucoes`, `tipo_publico`).

### O que são "os atributos" (referência: `generate_persona_flow_v3.py`)

A **Fase 1** do v3 (`_gerar_briefing`, e em produção `GeradorPersonas._gerar_atributos`)
recebe o briefing e o LLM idealiza de 3 a 5 **atributos comportamentais do grupo**, cada um
sendo `{chave: snake_case, valores: [3-5 categorias possíveis]}` (ex:
`estilo_decisao → [Maximizador, Satisfeito]`), além dos blocos demográficos.
Esses espectros são **os atributos** que o briefing deve criar. (A atribuição de um *valor
concreto* por persona é a Fase 2, fora do escopo desta spec.)

## 2. Backend — situação atual

O endpoint já existe e a metodologia v3 já está integrada:

- **`POST /personas/gerar-atributos`** — `apps/api-personas-sinteticas-quali/routes/personas.py:144`
- Schema `AtributosPayload` (`schemas.py:48`) **já possui** `quantidade`, `instrucoes`,
  `tipo_publico`, `nome_grupo`, `perfil_personas`, `contexto_produto`.
- `GeradorPersonas._gerar_atributos(instrucoes, quantidade, tipo_publico, nome_grupo,
  perfil_personas, contexto_produto)` (`gerador_personas.py:183`) **já aceita e usa** todos
  esses campos no prompt (inclui `Contexto do Produto / Serviço`).
- Resposta (adapter `_adapter_v3_to_legacy`, `gerador_personas.py:299`):

```jsonc
{
  "tipo_publico": "B2C",
  "nome_grupo": "...",
  "resumo_grupo": "...",
  "resumo_contexto_produto": "...",
  "categorias": [
    { "id": "comportamentais", "nome": "Comportamentais",
      "atributos": [ { "id": "estilo_decisao", "nome": "Estilo Decisao",
                       "tags": ["Maximizador", "Satisfeito"] } ] },
    { "id": "demograficos", "nome": "Demográficos",
      "atributos": [ { "id": "faixa_etaria", "nome": "Idade Mínima/Máxima",
                       "tags": ["25 a 40 anos"] }, /* ... */ ] }
  ],
  "_v3_briefing": { /* dados v3 crus, p/ Fase 2 */ }
}
```

Cada atributo: `{ id: string, nome: string, tags: string[] }`.

### Único gap backend

A função de serviço **descarta** `nome_grupo` e `contexto_produto`:

- `services/persona.py:449` → `gerar_atributos(quantidade, instrucoes, tipo_publico, *, provider)`
  chama `gerador._gerar_atributos(instrucoes, quantidade, tipo_publico=tipo_publico)` —
  sem `nome_grupo`/`contexto_produto`.
- `routes/personas.py:152` → não repassa `payload.nome_grupo`/`payload.contexto_produto`.

## 3. Decisões do usuário (gray areas resolvidas)

| # | Decisão | Escolha |
|---|---------|---------|
| D1 | Momento do disparo | **Ao clicar "Continuar" no briefing** (assíncrono, com loading; LLM ~10-30s) |
| D2 | Enriquecer geração | **Sim** — repassar `contexto_produto` + `nome_grupo` ao prompt da Fase 1 |
| D3 | Reentrar/editar briefing | **Regerar e substituir** — nova chamada descarta chips atuais e repopula |

## 4. Requisitos

### Funcionais

- **FR-01** — Ao clicar **Continuar** no `BriefingStep`, o sistema chama
  `POST /personas/gerar-atributos` com os campos do briefing
  (`quantidade=participantes`, `instrucoes=descricao`, `tipo_publico` derivado de
  `audience`, `nome_grupo=name`, `perfil_personas=descricao`, `contexto_produto=contexto`).
- **FR-02** — Durante a chamada, exibir estado de **carregando** no fluxo (botão Continuar
  desabilitado/spinner); o usuário não avança até a resposta (sucesso ou erro).
- **FR-03** — Em **sucesso**, mapear `categorias[].atributos[]` da resposta para
  `AttributeChip[]`, popular o estado de atributos do grupo e exibir o `AttributesStep`
  já preenchido com os atributos gerados pela IA.
- **FR-04** — Em **erro** (rede/LLM/timeout), exibir toast de erro e **não** avançar;
  permitir nova tentativa. (Fallback de mock é decisão de design — ver §6.)
- **FR-05** — A geração deve refletir o **tipo de público**: B2C → blocos demográficos B2C;
  B2B → blocos B2B (setor, porte, cargo, autoridade) mapeados para `category="b2b"`.
- **FR-06** — Reentrar no briefing, editar e clicar Continuar **regera e substitui** os
  atributos (descarta edições anteriores) — conforme D3.
- **FR-07** — Backend: `gerar_atributos` (serviço + rota) passa a repassar `nome_grupo` e
  `contexto_produto` (e `perfil_personas`) ao `GeradorPersonas._gerar_atributos`, para que o
  prompt da Fase 1 use o contexto do produto e o nome do grupo.
- **FR-08** — Tipo frontend `AtributosPayload` estendido para incluir `nome_grupo`,
  `perfil_personas`, `contexto_produto`; resposta tipada (`AtributosResponse`).

### Não-funcionais / restrições

- **NFR-01** — `quantidade` (participantes) deve respeitar 1–20 (validação já existe no
  backend, `routes/personas.py:146`); o front deve evitar enviar fora do range.
- **NFR-02** — Não quebrar o `useEffect` de sincronização B2B/B2C existente
  (`ReviewAttributesView.tsx:110`); a fonte dos chips passa a ser a IA, mas o flip de
  audience deve continuar coerente.
- **NFR-03** — Mudança backend deve manter compatibilidade com os demais chamadores de
  `gerar_atributos` (parâmetros novos opcionais, default `None`).
- **NFR-04** — Sem segredos novos; usa o `LLMProvider` já injetado.

## 5. Contrato de mapeamento (backend → `AttributeChip`)

`AttributeChip = { id, label, value, type: "range"|"list"|"boolean"|"freetext", category, source }`

| Campo chip | Origem |
|------------|--------|
| `id` | `atributo.id` (snake_case do backend) |
| `label` | `atributo.nome` |
| `value` | `atributo.tags.join(", ")` |
| `category` | `comportamentais` → `"behavioral"`; `demograficos` → `"demographic"`, **exceto** ids B2B (`setor_atividade`, `porte_empresa`, `cargo`, `autoridade_decisao`, `kpis_profissionais`) → `"b2b"` |
| `type` | inferência: `faixa_etaria`/`renda*` → `"range"`; `tags.length > 1` → `"list"`; senão `"freetext"` |
| `source` | `"ai"` (gerado por IA) |

> Categorias atuais do frontend (mock): `"demographic"`, `"behavioral"`, `"b2b"`
> (`apps/web/src/mocks/review-mock-data.ts`). O mapeador deve produzir essas três.

## 6. Pontos de design a confirmar na fase Design (não bloqueiam a spec)

- **DSGN-01** — Fallback em erro (FR-04): manter mock como fallback silencioso, ou só
  toast + bloquear avanço? Recomendação: **toast + bloquear** (não mascarar falha).
- **DSGN-02** — Onde colocar o estado de loading: no `BriefingStep` (botão) ou um overlay
  no `ReviewAttributesView`. Recomendação: botão "Continuar" com spinner + disabled.
- **DSGN-03** — Mapeador como util pura testável (`mapAtributosToChips`) em
  `features/review/` — facilita teste unitário (TESTING: front usa vitest).

## 7. Fora de escopo

- Geração das personas em si (Fase 2+, `gerar-direto` SSE) — já funciona e não muda.
- Persistência dos atributos no grupo (`criarGrupo` com `attributes`) — já ocorre no
  `handleGenerate`; esta spec só muda **a origem** dos chips (IA em vez de mock).
- Edição manual de chips no `AttributesStep` — comportamento atual preservado.
- Preview de personas (`gerar-preview`).

## 8. Critérios de aceite

- **AC-01** — Preencher briefing B2C (nome, perfil, contexto, participantes) e clicar
  Continuar → após loading, `AttributesStep` mostra atributos comportamentais e demográficos
  **derivados do texto digitado** (não os valores fixos do mock).
- **AC-02** — Trocar audience para B2B e gerar → aparecem os 4 atributos profissionais
  (setor, porte, cargo, autoridade) no bloco Profissional (`category="b2b"`).
- **AC-03** — Editar o briefing (ex: mudar o perfil) e clicar Continuar de novo →
  atributos são **regenerados e substituídos**.
- **AC-04** — Backend: chamada a `/personas/gerar-atributos` com `contexto_produto` faz o
  prompt da Fase 1 considerar o contexto (verificável via log/resposta `resumo_contexto_produto`).
- **AC-05** — Falha simulada do LLM → toast de erro, usuário permanece no briefing, sem
  avançar com dados falsos.

## 9. Arquivos impactados (estimativa)

**Backend** (`apps/api-personas-sinteticas-quali`):
- `services/persona.py` — assinatura `gerar_atributos` (+`nome_grupo`, `perfil_personas`, `contexto_produto`).
- `routes/personas.py` — repassar campos do `payload` (FR-07).

**Frontend** (`apps/web`):
- `services/synthetic-users/personas-api.ts` — estender `AtributosPayload` + tipo de resposta (FR-08).
- `features/review/ReviewAttributesView.tsx` — `handleBriefingContinue` assíncrono + loading + mapeamento (FR-01..06).
- `features/review/` — novo util `mapAtributosToChips` (DSGN-03) + teste vitest.
- `features/review/steps/BriefingStep.tsx` — estado de loading no botão Continuar (FR-02).
