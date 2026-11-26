# [US-030B] Progresso Preciso na Geração de Personas

**Scope:** Medium (backend: 2 arquivos, frontend: 2 arquivos)
**Status:** Draft

## Contexto

O backend (`apps/api-personas-sinteticas-quali`) emite eventos SSE de progresso durante a geração de personas, mas o cálculo do `progresso_percentual` é impreciso para múltiplas personas. O sistema atual usa pesos relativos por sub-etapa dentro de cada persona, mas não contabiliza corretamente o **total absoluto de etapas** considerando todas as personas. O frontend (`apps/web`) apenas repassa o `progresso_percentual` recebido sem ter visibilidade do progresso global real.

### Problema

Quando 2 personas são geradas e existem 11 sub-etapas por persona (fluxo padrão), o total real de eventos é **22 etapas**. Cada etapa deveria representar `100% / 22 = ~4,5%` de incremento. Porém, o cálculo atual em `calcular_progresso()` usa uma fórmula baseada em pesos relativos que produz saltos irregulares e não reflete o progresso linear real.

**Exemplo concreto (estado atual vs. desejado):**
- 2 personas, 11 etapas cada = 22 etapas totais
- Cada etapa deveria valer: `100 / 22 = 4,545...%`
- Etapa 1 (persona 1, perfis): 4,5% | Etapa 12 (persona 2, narrativa): 54,5%
- Atualmente: o progresso salta de forma não-linear (ex: 0% → 4% → 19% → 31%...)

## Objetivo

Implementar um algoritmo de progresso **linear e previsível** que:
1. Contabilize `total_etapas = quantidade_personas * etapas_por_persona`
2. Calcule `progresso_percentual = (etapa_global_atual / total_etapas) * 100`
3. Emita nos eventos SSE os campos `etapa_global_atual` e `total_etapas` para o frontend

## Requisitos

### REQ-01: Cálculo linear de progresso no backend

- **O que:** Substituir a fórmula baseada em pesos por um cálculo linear baseado em contagem absoluta de etapas
- **Onde:** `apps/api-personas-sinteticas-quali/services/progress.py`
- **Fórmula:**
  ```
  total_etapas = total_personas * len(etapas)
  etapa_global_atual = (persona_atual * len(etapas)) + posicao_sub_etapa
  progresso_percentual = (etapa_global_atual / total_etapas) * 100
  ```
- **Regras:**
  - Manter retro-compatibilidade: os campos existentes (`sub_etapa`, `sub_etapa_label`, `persona_atual`, `total_personas`, `sub_etapa_atual`, `total_sub_etapas`) continuam sendo emitidos
  - Adicionar campos novos ao payload: `etapa_global_atual` e `total_etapas`
  - O `progresso_percentual` passa a usar a fórmula linear (breaking change intencional — o frontend já consome esse campo)
  - Cap em 99.9% (só atinge 100% no evento `concluido`)
  - O fluxo `skip_perfis=True` (confirmar-preview) deve descontar a etapa "perfis" do cálculo (10 etapas por persona em vez de 11)
  - O fluxo `modo_arquivo=True` usa `ETAPAS_ARQUIVO` (12 etapas por persona)

### REQ-02: Manter interface `calcular_progresso()` compatível

- **O que:** A assinatura da função `calcular_progresso()` permanece a mesma
- **Onde:** `apps/api-personas-sinteticas-quali/services/progress.py`
- **Regras:**
  - Os callers existentes (`_worker_persona`, `gerar_personas_sse`, `gerar_direto_sse`, `confirmar_preview_sse`, `gerar_de_arquivo_sse`) não precisam ser alterados
  - O `dict` retornado ganha 2 campos novos mas mantém todos os existentes
  - Os pesos (`ETAPAS_PADRAO[*][2]`) podem ser mantidos na estrutura para referência futura, mas não influenciam mais o `progresso_percentual`

### REQ-03: Emitir `total_etapas` e `etapa_global_atual` no payload SSE

- **O que:** Incluir no dict de retorno de `calcular_progresso()` dois campos extras
- **Payload atualizado:**
  ```json
  {
    "tipo": "progresso",
    "etapa": "persona",
    "progresso_percentual": 54.5,
    "persona_atual": 1,
    "total_personas": 2,
    "persona_nome": "Maria Silva",
    "sub_etapa": "narrativa",
    "sub_etapa_label": "Compondo narrativa...",
    "sub_etapa_atual": 1,
    "total_sub_etapas": 11,
    "etapa_global_atual": 12,
    "total_etapas": 22,
    "atual": 1,
    "total": 2
  }
  ```

### REQ-04: Frontend consome `etapa_global_atual` / `total_etapas`

- **O que:** Atualizar a interface `SSEChunk` e propagar os novos campos para o `ProcessingMeta`
- **Onde:**
  - `apps/web/src/features/synthetic-users/services/personas-sse.ts` — adicionar campos na interface
  - `apps/web/src/providers/ReviewContext.tsx` — adicionar `etapaGlobalAtual` e `totalEtapas` ao `ProcessingMeta`
  - `apps/web/src/features/review/ReviewAttributesView.tsx` — propagar novos campos no `updateProcessing()`
- **Regras:**
  - O frontend continua usando `progresso_percentual` como valor principal da barra de progresso (que agora será linear)
  - Os campos `etapaGlobalAtual` e `totalEtapas` ficam disponíveis no `ProcessingMeta` para exibição futura (ex: "Etapa 12 de 22")
  - Nenhuma mudança visual é requerida nesta US — apenas o progresso se torna linear e preciso

### REQ-05: Evento inicial "perfis" emite progresso 0% com total correto

- **O que:** O primeiro evento SSE (etapa "perfis" no fluxo padrão/direto) deve conter o `total_etapas` correto desde o início
- **Onde:** Os callers que fazem `yield _sse(calcular_progresso(0, quantidade, "perfis"))` em `services/persona.py`
- **Regras:**
  - `progresso_percentual = 0` no primeiro evento
  - `total_etapas = quantidade * 11` (padrão) ou `quantidade * 10` (skip_perfis) ou `1 * 12` (arquivo)
  - O frontend recebe o total desde o primeiro evento e pode calcular ETA a partir do segundo evento real

## Tabela de etapas por fluxo

| Fluxo | Etapas por persona | Exemplo: 3 personas |
|-------|-------------------|---------------------|
| Padrão (`gerar_personas_sse`, `gerar_direto_sse`) | 11 (`ETAPAS_PADRAO`) | 33 etapas, cada uma = 3,03% |
| Confirmar preview (`confirmar_preview_sse`) | 10 (`_ETAPAS_SEM_PERFIS`) | 30 etapas, cada uma = 3,33% |
| Arquivo (`gerar_de_arquivo_sse`) | 12 (`ETAPAS_ARQUIVO`) | 12 etapas (sempre 1 persona), cada uma = 8,33% |

## Referência: Sub-etapas do fluxo padrão (ETAPAS_PADRAO)

| # | Key | Label |
|---|-----|-------|
| 1 | perfis | Gerando perfis demográficos... |
| 2 | narrativa | Compondo narrativa... |
| 3 | personalidade | Mapeando personalidade... |
| 4 | axiomas | Definindo axiomas e valores... |
| 5 | conhecimento | Mapeando conhecimento... |
| 6 | voz | Definindo perfil de voz... |
| 7 | ancoras | Criando âncoras de contexto... |
| 8 | ignorancia | Mapeando ignorância... |
| 9 | midia | Definindo hierarquia de mídia... |
| 10 | resumo | Gerando resumo... |
| 11 | prompt | Finalizando persona... |

## Comportamento em edge cases

| Caso | Comportamento |
|------|--------------|
| Apenas 1 persona | total_etapas = 11; cada etapa = 9,09% — linear |
| Erro em uma persona (worker falha) | Progresso da persona errônea fica no último valor emitido; próximas personas continuam incrementando normalmente |
| Backend emite "fake" progress durante _gerar_perfis_basicos | Esses eventos continuam com progresso_percentual baixo (< primeiro evento real da persona 1); frontend ignora via Math.max existente |
| 0 personas geradas (perfis retornam vazio) | evento_concluido emitido com quantidade=0; sem eventos de progresso intermediários |

## Arquivos impactados

| Arquivo | Alteração |
|---------|-----------|
| `apps/api-personas-sinteticas-quali/services/progress.py` | Refatorar `calcular_progresso()` para fórmula linear; adicionar campos `etapa_global_atual`, `total_etapas` |
| `apps/api-personas-sinteticas-quali/tests/test_progress.py` | Atualizar testes para validar nova fórmula e novos campos |
| `apps/web/src/features/synthetic-users/services/personas-sse.ts` | Adicionar `etapa_global_atual` e `total_etapas` à interface `SSEChunk` |
| `apps/web/src/providers/ReviewContext.tsx` | Adicionar `etapaGlobalAtual` e `totalEtapas` ao `ProcessingMeta` |
| `apps/web/src/features/review/ReviewAttributesView.tsx` | Propagar novos campos no `updateProcessing()` |

## Fora do escopo

- Mudanças visuais no banner de progresso (coberto por spec `personas-progress-eta`)
- Alterar a ordem ou quantidade de sub-etapas
- Persistir histórico de tempo/progresso
- Notificações push ao concluir
- Remover os pesos da estrutura `ETAPAS_PADRAO` (podem ser úteis futuramente para ETA ponderado)

## Critérios de aceite

1. Para N personas com 11 etapas cada, o `progresso_percentual` avança linearmente: etapa K emite `(K / (N*11)) * 100`
2. O payload SSE contém `etapa_global_atual` e `total_etapas` em todos os eventos de tipo `progresso`
3. O primeiro evento (`perfis`) contém `total_etapas` correto e `progresso_percentual = 0`
4. Testes unitários em `test_progress.py` validam: linearidade, campos novos, edge cases (1 persona, skip_perfis, modo_arquivo)
5. Frontend TypeScript compila sem erros (`pnpm build` em `apps/web`)
6. O `ProcessingMeta` expõe `etapaGlobalAtual` e `totalEtapas`
