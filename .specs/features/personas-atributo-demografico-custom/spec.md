# Atributos custom (demográfico + firmográfico) ponta-a-ponta (briefing → ficha → PDF) Specification

## Problem Statement

Na página `/personas/briefing`, ao adicionar um **novo atributo** com **tags/valores** nas seções "Demográficos" ou "Profissional" (firmográfico/B2B) e clicar em "Gerar personas", o frontend **envia** o atributo, mas ele **desaparece**: não aparece na ficha da persona nem no PDF exportado. O motivo é que "demográficos" e "firmográficos" são **whitelists fechados de chaves fixas** em todas as camadas do backend e do PDF; apenas a lista livre `atributos_comportamentais` percorre o fluxo ponta-a-ponta. Um atributo custom (id fora do whitelist) é descartado na indexação, não tem slot no schema de saída por persona, nunca é aplicado na correção determinística, não é persistido, não é projetado na ficha e não é renderizado no PDF.

Além disso, o firmográfico custom hoje **vazaria** para a seção demográfica, porque o frontend funde `b2b`→`demograficos` no payload (`map-chips-to-atributos.ts:17-22`); e a seção "Dados firmográficos" da ficha é gateada por `tipo_publico=="B2B"` **case-sensitive** (`persona_dados.py:268`), que pode zerar o bloco quando o tipo chega em minúsculas.

O objetivo é fazer o atributo custom (demográfico **e** firmográfico) fluir **de ponta a ponta** — gerado por persona, persistido, projetado na ficha e renderizado no PDF — aparecendo na seção **correta** ("Dados demográficos" ou "Dados firmográficos"), espelhando o tratamento livre que os comportamentais já recebem.

## Goals

- [ ] Um atributo **demográfico** custom (label + tags) é atribuído a cada persona, persistido, e aparece na seção "Dados demográficos" da ficha e do PDF.
- [ ] Um atributo **firmográfico** custom (bloco "Profissional", só B2B) é atribuído a cada persona, persistido, e aparece na seção "Dados firmográficos" da ficha e do PDF — **não** na demográfica.
- [ ] O gate B2B (`tipo_publico=="B2B"`) vira **case-insensitive**, garantindo que a seção firmográfica renderize para personas B2B.
- [ ] Zero regressão: atributos demográficos/firmográficos fixos e atributos comportamentais continuam funcionando como hoje; a inferência B2B (`_inferir_tipo_publico`) permanece intacta.

## Out of Scope

Explicitamente excluído para evitar scope creep.

| Feature | Motivo |
| ------- | ------ |
| Atributos comportamentais custom | **Já funcionam** ponta-a-ponta (path `atributos_comportamentais`) — não é alvo. |
| Tornar editáveis os campos B2B **fixos** (`B2BPersonaV3`: características da empresa, etc.) | Só **adicionar** firmográfico custom além dos fixos; os fixos permanecem. |
| Editar/remover atributos demográficos custom de personas já geradas (backfill/migração) | Personas antigas continuam sem o campo; sem re-geração não há dado. Só vale para gerações novas. |
| Persona-ficha PDF no backend | Não existe; o PDF da persona é client-side. O único PDF no backend é o de entrevista (`adapters/pdf/pdf_export.py`), fora de escopo. O `exportPersonasBulk`/`bulk-export` (server-side) é **código morto** (sem caller), fora de escopo. |

> ⚠️ **CORREÇÃO (UAT, 2026-07-08):** o PDF real da `/personas` é **`apps/web/src/lib/export-persona.ts`** (`exportPDF` no modal da ficha, `exportGroupPDF` no grid) — NÃO o `export-research-pdf.ts` referenciado abaixo (esse é do fluxo de *research*). T7 alterou o arquivo errado; o fix correto foi aplicado em `export-persona.ts` (commit `f16c28e8`, funções `demografiaSectionHtml`/`firmograficosSectionHtml` + teste). O `export-research-pdf.ts` também foi corrigido (T7) e continua válido para o fluxo de research. Todas as referências a `export-research-pdf.ts` no design/tasks abaixo devem ser lidas **também** como `export-persona.ts`.
| Tornar o whitelist demográfico fixo editável (renomear/remover campos padrão) | Só **adicionar** custom além dos fixos; os fixos permanecem. |

---

## Current-State Map (diagnóstico — base para Design/Tasks)

O fluxo do custom demográfico e onde ele é descartado (todos confirmados por leitura de código):

**Frontend (envia corretamente — sem bug):**
- Add atributo: `apps/web/src/features/review/components/AttributeAddPopover.tsx:31-38` → chip `{id, label, value:"", type:"list", category:"demographic", source:"ai"}`.
- Add tags: `apps/web/src/features/review/components/AttributeTable.tsx:82-89` → `chip.value` vira string separada por vírgula (`"Solteiro, Casado"`).
- Gerar: `apps/web/src/features/review/ReviewAttributesView.tsx:228-337` (`handleGenerate`). Envia em **duas chamadas**:
  - `POST /personas/grupos` (`personas-api.ts:83-88`) — carrega os chips (id/label/value/category).
  - Ticket SSE `POST /personas/gerar-direto/ticket` + `GET /personas/gerar-direto/stream` — `atributos = mapChipsToAtributos(...)` (`apps/web/src/features/review/lib/map-chips-to-atributos.ts`), custom cai em `categorias[id="demograficos"].atributos[]={id, nome:label, tags:[...]}`.

**Backend — pontos de descarte (`apps/api-personas-sinteticas-quali`):**
1. **Indexação** — `gerador_personas.py:406` `if "demograf" in cat_id:` roteia o custom para o dict `demo` (não para `comp`).
2. **Schema de saída por persona sem slot livre** — `DemografiaIndividualV3` (`schemas_v3.py:403-417`) é struct fixa; a única lista livre é `atributos_comportamentais: List[AtributoPersonaV3]` (`schemas_v3.py:444`). O prompt (`gerador_personas.py:647`) manda só os comportamentais para lá.
3. **Correção determinística só conhece chaves fixas** — `_validar_e_corrigir_perfis` (`gerador_personas.py:443-592`) lê de `demo` só ramos hard-coded (genero, classe_social, faixa_etaria, escolaridade, estado_civil, localizacao, ocupacao, B2B). Chave custom nunca é aplicada.
4. **Normalização (path briefing-IA) apaga custom** — `_normalizar_demograficos` (`gerador_personas.py:154-186`) reconstrói a categoria "demograficos" só de `DEMOGRAFICOS_COMUNS + B2C/B2B` — ids custom são apagados. (Nota: a rota gerar-direto pula `_gerar_atributos`, mas manter consistência aqui evita regressão no path IA.)
5. **Persistência** — `_worker_persona` (`persona_generation.py:224-246`) grava `perfil_basico` (fixo) + `atributos_comportamentais`. Nenhum campo demográfico livre.
6. **Projeção da ficha** — `perfil_detalhe` (`domain/persona_dados.py:190-404`) lê demografia só por chaves fixas (`:338-351`). Livre só o comportamental (`badges` `:322-329`; `atributosComportamentais` `:162-187`).
7. **Contrato de resposta** — `PersonaDetalheResponse` (`schemas_v3.py:779-808`) só tem `atributosComportamentais` (`:800`) como lista livre; não há campo demográfico custom.

**Frontend — ficha e PDF (whitelist):**
8. **Ficha** — `PersonaProfileSections.tsx` / `PersonaCoreDataAccordions` — bloco "Dados demográficos" é campos fixos; "Dados comportamentais" itera `atributosComportamentais` (livre). Tipo `PersonaProfile` (`apps/web/src/features/users/types.ts`).
9. **PDF** — `apps/web/src/lib/export-research-pdf.ts:395-408` (bloco demográfico = whitelist fixo) vs `:410-417` (comportamental = itera `atributosComportamentais`); bloco firmográfico `:419-427` = whitelist fixo (5 campos do `user.b2b`).

**Firmográfico (dimensão adicionada):**
- FE add: `AttributeAddPopover` disponível no bloco "Profissional" (`AttributeTable.tsx:271-277`), category `b2b`; bloco só visível em briefing **B2B**.
- FE roteamento: `chipCategory` marca `b2b` só p/ ids ∈ `B2B_IDS` (`map-atributos-to-chips.ts:4-17`); `categoriaFor` **funde `b2b`→`demograficos`** (`map-chips-to-atributos.ts:17-22`) — custom firmográfico perde a identidade de categoria.
- BE: firmográfico custom cai em `demo` (`gerador_personas.py:406`); correção só trata ids B2B fixos (`setor_atividade`/`porte_empresa`/`autoridade_decisao`/`cargo`, `:548-559`); sem lista livre.
- BE saída: `B2BPersonaV3` (`schemas_v3.py:428-434`) = struct fixo de 5 campos; sem slot livre.
- BE projeção/ficha/PDF: seção "Dados firmográficos" = 5 campos fixos, gateada por `tipo_publico=="B2B"` **case-sensitive** (`persona_dados.py:268`).
- **Chave da solução:** custom firmográfico tem `id ∉ B2B_IDS` → roteável para uma categoria `firmograficos` **sem** afetar os B2B padrão (que ficam em `demograficos`, preservando `_inferir_tipo_publico`).

**Padrão a espelhar:** a seção "Dados comportamentais" (feature `persona-ficha-dados-comportamentais`, decisão D-COMP-01) implementa exatamente a lista livre `rótulo: valor` desejada — a solução replica esse padrão para demográficos **e** firmográficos.

---

## User Stories

### P1: Atributo demográfico custom gerado e persistido por persona ⭐ MVP

**User Story**: Como analista criando personas no briefing, quero que um atributo demográfico que eu adiciono (com tags) seja atribuído a cada persona gerada, para que a persona tenha aquele traço demográfico personalizado.

**Why P1**: Sem geração + persistência, não há dado para exibir na ficha nem no PDF — é a base de tudo.

**Acceptance Criteria**:

1. WHEN o payload de geração contém um atributo em `categorias[id="demograficos"]` cujo id **não** pertence ao whitelist demográfico fixo THEN o sistema SHALL tratá-lo como atributo demográfico livre (não descartar na indexação).
2. WHEN uma persona é gerada com um atributo demográfico custom disponível THEN o sistema SHALL atribuir à persona **um valor** para esse atributo, escolhido/coerente com as **tags** fornecidas no briefing.
3. WHEN a persona é persistida THEN o sistema SHALL gravar o atributo demográfico custom numa lista livre (`{nome/rótulo, valor}`), análoga a `atributos_comportamentais`, sem sobrescrever os campos demográficos fixos nem os comportamentais.
4. WHEN nenhum atributo demográfico custom é informado no briefing THEN o sistema SHALL manter o comportamento atual (lista vazia/ausente), sem regressão nos campos fixos.

**Independent Test**: Gerar um grupo com um atributo "Estado civil" (tags: Solteiro, Casado) e inspecionar o registro persistido (`dados`) — deve conter a lista demográfica livre com `{Estado civil: <um dos valores>}` para cada persona.

---

### P2: Atributo demográfico custom visível na ficha da persona

**User Story**: Como analista, quero ver o atributo demográfico custom na ficha da persona, na seção "Dados demográficos", para conferir o traço vinculado àquela persona.

**Why P2**: É o primeiro ponto de consumo visível; depende de P1 estar persistido.

**Acceptance Criteria**:

1. WHEN `GET /personas/{id}` é chamado para uma persona com atributo demográfico custom persistido THEN a resposta SHALL incluir os atributos demográficos custom como lista `{nome, valor}` (novo campo no contrato, análogo a `atributosComportamentais`).
2. WHEN a ficha da persona é aberta THEN a UI SHALL renderizar os atributos demográficos custom **dentro/junto da seção "Dados demográficos"**, no formato `rótulo: valor`, abaixo dos campos fixos.
3. WHEN um item custom tem `nome` ou `valor` vazio THEN o sistema SHALL filtrá-lo (não exibir linha vazia), espelhando o filtro dos comportamentais.
4. WHEN a persona não tem atributos demográficos custom THEN a seção "Dados demográficos" SHALL exibir apenas os campos fixos, como hoje.

**Independent Test**: Abrir a ficha (`PersonaExplorerModal`) de uma persona gerada com "Estado civil" — a linha `Estado civil: Casado` aparece na seção demográfica.

---

### P3: Atributo demográfico custom no PDF exportado

**User Story**: Como analista, quero que o PDF exportado da persona inclua o atributo demográfico custom no bloco "Dados demográficos", para compartilhar a ficha completa.

**Why P3**: Consumo final; depende de P2 (mesmo dado no `PersonaProfile`).

**Acceptance Criteria**:

1. WHEN o PDF da persona é exportado (`export-research-pdf.ts`) e a persona tem atributos demográficos custom THEN o bloco "Dados demográficos" SHALL renderizar cada atributo custom como `rótulo: valor`, abaixo dos campos fixos.
2. WHEN a persona não tem atributos custom THEN o bloco "Dados demográficos" SHALL renderizar somente os campos fixos (sem bloco/linha vazia).

**Independent Test**: Exportar o PDF de uma persona com "Estado civil" e verificar a linha no bloco demográfico do PDF.

---

### P4: Atributo firmográfico custom ponta-a-ponta (B2B)

**User Story**: Como analista criando personas B2B, quero adicionar um atributo firmográfico (bloco "Profissional", ex.: "Faturamento anual") com tags e vê-lo na seção "Dados firmográficos" da ficha e do PDF, para caracterizar a empresa/atuação da persona.

**Why P4**: Mesma classe de problema dos demográficos, mas com roteamento próprio (custom vs B2B padrão) e o gate B2B a corrigir. Independente de P1-P3.

**Acceptance Criteria**:

1. WHEN um chip de category `b2b` com `id ∉ B2B_IDS` é enviado THEN o frontend SHALL colocá-lo numa categoria `firmograficos` do payload (não fundir em `demograficos`).
2. WHEN o payload tem a categoria `firmograficos` THEN o backend SHALL tratá-la como lista firmográfica livre e atribuir 1 valor por persona (round-robin sobre tags), gravando em `atributos_firmograficos`.
3. WHEN um chip de category `b2b` com `id ∈ B2B_IDS` (padrão) é enviado THEN ele SHALL continuar em `demograficos` e a inferência `_inferir_tipo_publico` SHALL permanecer correta (B2B).
4. WHEN a ficha/PDF de uma persona B2B com firmográfico custom é exibida THEN o atributo SHALL aparecer na seção **"Dados firmográficos"** (após os campos fixos), NÃO na demográfica.
5. WHEN `tipo_publico` chega como "b2b"/"B2B"/" B2B " (qualquer caixa/espaço) THEN o gate SHALL reconhecer como B2B (case-insensitive) e renderizar a seção firmográfica.

**Independent Test**: Gerar grupo B2B com "Faturamento anual" (tags) e ver a linha na seção "Dados firmográficos" da ficha e do PDF — e confirmar que não aparece na demográfica.

---

## Edge Cases

- WHEN o mesmo label custom colide (case/acentuação) com um campo demográfico **fixo** (ex.: "Estado civil") THEN o sistema SHALL evitar duplicar a linha na ficha/PDF (preferir o valor custom ou o fixo, sem exibir ambos). *(Definir regra no Design.)*
- WHEN o id custom contém a substring "demograf" ou colide com um id de whitelist THEN o roteamento SHALL continuar correto (custom ≠ chave fixa).
- WHEN o LLM não retorna valor para o atributo custom de uma persona THEN o sistema SHALL omitir o item daquela persona (sem inventar), não quebrar a geração.
- WHEN o label custom tem acentuação/caixa (PT-BR) THEN o rótulo exibido SHALL preservar a acentuação (reusar o padrão `rotulo`/`titlecase_ptbr` já adotado em comportamentais — D-COMP-01/D-ACC-01).
- WHEN há múltiplos atributos demográficos custom THEN todos SHALL aparecer, na ordem enviada no briefing.
- WHEN um briefing é **B2C** THEN o bloco "Profissional" não é exibido → não há firmográfico custom (sem impacto).
- WHEN um id firmográfico custom colide com um campo B2B fixo (rótulo igual) THEN o sistema SHALL deduplicar por rótulo na seção firmográfica (mesma regra do demográfico DEMO-09).
- WHEN uma persona B2B tem firmográfico custom mas nenhum campo B2B fixo preenchido THEN a seção "Dados firmográficos" SHALL renderizar mesmo assim (incluir a lista custom no gate de "tem conteúdo").

---

## Requirement Traceability

| Requirement ID | Story | Task | Status |
| -------------- | ----- | ---- | ------ |
| DEMO-01 | P1: extração custom como livre | T1 | Implementado (aguarda UAT) |
| DEMO-02 | P1: valor por persona (round-robin determinístico) | T1 | Implementado (aguarda UAT) |
| DEMO-03 | P1: persistência da lista demográfica livre | T1 | Implementado (aguarda UAT) |
| DEMO-04 | P1: sem regressão nos fixos/comportamentais | T1 | Implementado (aguarda UAT) |
| DEMO-05 | P2: campo no contrato + projeção em `perfil_detalhe` | T2, T3 | Implementado (aguarda UAT) |
| DEMO-06 | P2: tipo `PersonaProfile` + render na seção demográfica da ficha | T5, T6 | Implementado (aguarda UAT) |
| DEMO-07 | P2: filtro de itens vazios | T3, T6 | Implementado (aguarda UAT) |
| DEMO-08 | P3: render no bloco demográfico do PDF | T7 | Implementado (aguarda UAT) |
| DEMO-09 | Edge: colisão de rótulo (dedupe) / acentuação | T3 | Implementado (aguarda UAT) |
| FIRM-01 | P4: frontend roteia custom b2b → categoria `firmograficos` | T4 | Implementado (aguarda UAT) |
| FIRM-02 | P4: backend gera/persiste `atributos_firmograficos` (round-robin) | T1 | Implementado (aguarda UAT) |
| FIRM-03 | P4: inferência B2B intacta (B2B padrão fica em `demograficos`) | T1, T4 | Implementado (aguarda UAT) |
| FIRM-04 | P4: contrato + projeção firmográfica + gate B2B case-insensitive | T2, T3 | Implementado (aguarda UAT) |
| FIRM-05 | P4: ficha + PDF exibem firmográfico custom na seção correta | T6, T7 | Implementado (aguarda UAT) |

**ID format:** `DEMO-[NUMBER]` / `FIRM-[NUMBER]`
**Status values:** Pending → In Design → In Tasks → Implementing → Verified
**Coverage:** 14 total, 14 mapeados a tasks (T1–T8), 0 não-mapeados ✅ — tasks agrupadas por arquivo/camada (cada task cobre ambas as dimensões que tocam o mesmo arquivo, evitando edições duplicadas).

> **Decisão de estratégia (context.md D1):** a atribuição do valor por persona é **determinística** (loop de correção, sem alterar o schema de saída do LLM) — por isso DEMO-02 refere valor round-robin, não emissão via schema.

---

## Success Criteria

- [ ] Gerar personas com um atributo demográfico custom + tags e ver o valor atribuído a cada persona na ficha (seção "Dados demográficos").
- [ ] O mesmo valor aparece no PDF exportado da persona (bloco "Dados demográficos").
- [ ] Gerar grupo **B2B** com atributo firmográfico custom + tags e ver o valor na seção "Dados firmográficos" da ficha e do PDF (não na demográfica).
- [ ] Seção "Dados firmográficos" renderiza para personas B2B mesmo com `tipo_publico` em minúsculas (gate case-insensitive).
- [ ] Atributos fixos (demográficos + firmográficos) e comportamentais inalterados; inferência B2B intacta (nenhuma regressão) — validado em ao menos 1 geração real B2C e 1 B2B.
- [ ] Persona sem atributo custom não exibe seção/linha vazia.
