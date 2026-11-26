# Acentuação dos atributos comportamentais Specification

**Scope:** Large — geração (schema+prompt LLM) + migração de dados existentes
**Design:** inline (abaixo)
**Tasks:** inline (abaixo)
**Status:** ✅ Parte A (geração) implementada e verificada; Parte B (script de migração) implementada — dry-run/apply a rodar pelo usuário sob VPN.

## Problem Statement

Na ficha da persona (`/personas`), o **nome** e o **valor** dos atributos comportamentais
aparecem sem acentuação (ex.: "Frequencia de Compra", "Media"). Causa raiz: o atributo nasce
apenas como `chave` em snake_case ASCII (`AtributoGrupoV3.chave`, `AtributoPersonaV3.chave` —
"em snake_case"); o `nome` é derivado com `chave.replace("_"," ").title()`
(`gerador_personas.py:351,685`), então **o acento nunca foi capturado** — não existe rótulo
acentuado em lugar nenhum. O `valor` deveria herdar acento dos `valores` do grupo, mas nem
sempre herda.

Re-acentuar português é tarefa de NLP (não-determinística) — não há solução puramente de
código/leitura. A correção real é (A) na **fonte** (LLM emite rótulo/valor acentuados) para
personas novas e (B) uma **migração via LLM** para as personas já salvas.

## Goals

- [ ] Personas **novas**: `nome` e `valor` dos atributos comportamentais com acentuação PT-BR correta.
- [ ] Personas **existentes**: migração best-effort re-acentua `nome`/`valor` no `dados` salvo.
- [ ] `chave` permanece snake_case ASCII (contrato interno de rastreabilidade inalterado).
- [ ] Fallback retrocompatível: briefings antigos sem rótulo continuam derivando de `chave`.

## Out of Scope

| Feature | Motivo |
| --- | --- |
| Acentuar outros campos (demográficos, narrativa) | Fora do pedido; foco é comportamental. |
| Rodar a migração automaticamente no deploy | É one-off, custa tokens e toca RDS; roda manual com dry-run. |
| Trocar `chave` para não-ASCII | Quebra `_norm`/matching e rastreabilidade; mantém-se snake_case. |
| Normalização de leitura já entregue (title-case/sentence-case) | Já feita (D-COMP-01 D5/D6); compõe com o dado acentuado. |

---

## User Stories

### P1: Geração produz rótulo e valor acentuados ⭐ MVP

**User Story**: Como usuário, quero que personas recém-geradas mostrem os atributos
comportamentais com acentuação correta.

**Acceptance Criteria**:

1. WHEN o briefing do grupo (Fase 1) é gerado THEN cada `AtributoGrupoV3` SHALL conter
   `rotulo` (nome legível, acentuação PT-BR) além de `chave` (snake_case) e `valores`
   (também com acentuação correta).
2. WHEN uma persona (Fase 2) é gerada THEN o `nome` salvo em `dados.atributos_comportamentais`
   SHALL vir do `rotulo` acentuado (fallback: `title(chave)` quando ausente).
3. WHEN o `valor` é atribuído THEN ele SHALL corresponder ao `valor` acentuado do grupo
   (reconcile mapeia para a tag acentuada).
4. WHEN um briefing legado sem `rotulo` é processado THEN o sistema SHALL continuar derivando
   `nome` de `chave` sem erro (retrocompat).

**Independent Test**: Gerar um grupo novo → `GET /personas/{id}` → `atributosComportamentais`
com nome/valor acentuados.

### P1: Migração re-acentua personas existentes ⭐ MVP

**User Story**: Como usuário, quero que as personas já criadas passem a exibir acentuação
correta sem precisar recriá-las.

**Acceptance Criteria**:

1. WHEN o script roda em `--dry-run` THEN ele SHALL listar as mudanças propostas (nome/valor
   antigos → acentuados) SEM gravar.
2. WHEN roda em `--apply` THEN ele SHALL atualizar `dados.atributos_comportamentais` (nome e
   valor) de cada persona no banco, preservando `id`/`chave`/`valor` semanticamente.
3. Re-acentuação SHALL ser deduplicada (cada string distinta é re-acentuada uma vez via LLM)
   para minimizar custo de tokens.
4. O script SHALL ser idempotente (rodar de novo sobre dado já acentuado não corrompe).
5. O script SHALL ser executado manualmente (exige VPN p/ RDS dev + credenciais LLM).

**Independent Test**: `--dry-run` mostra diffs coerentes; após `--apply`, `GET /personas/{id}`
de uma persona antiga mostra acentuação.

---

## Edge Cases

- WHEN LLM re-acentua e devolve texto alterado além do acento (palavra trocada) THEN o script
  SHALL manter a comparação `_norm` (sem acento/caixa) igual à origem; se divergir, **descarta**
  a sugestão e mantém o original (guarda contra alucinação).
- WHEN atributo sem `nome`/`valor` THEN item ignorado (já tratado na projeção).
- WHEN persona com `dados` corrompido/sem comportamentais THEN pulada sem erro.
- WHEN a chamada LLM falha p/ um lote THEN o script registra e segue (não aborta tudo).

---

## Design (inline)

### Parte A — Geração (novos)

**Schema (`schemas_v3.py`):**
- `AtributoGrupoV3`: novo campo `rotulo: str = Field(..., description="Nome legível do atributo
  com acentuação PT-BR correta.")` (mantém `chave` snake_case, `valores`).
- `AtributoPersonaV3`: novo campo opcional `rotulo: Optional[str] = None` (Fase 2 ecoa o rótulo
  do grupo; opcional p/ tolerar saída sem ele).

**Prompts (`gerador_personas.py`):**
- Linha ~244 (Fase 1): exigir, por atributo, `chave` (snake_case), **`rotulo`** (nome legível,
  acentuação correta) e `valores` (com acentuação PT-BR correta).
- Linha ~645 (Fase 2): exigir por atributo `chave`, **`rotulo`** (repita o rótulo acentuado do
  briefing) e `valor` (categoria acentuada).

**Montagem (`gerador_personas.py`):**
- Linha 351 (categorias do grupo): `"nome": attr.get("rotulo") or attr.get("chave","").replace("_"," ").title()`.
- Linha 685 (persona flat): `"nome": a.rotulo or a.chave.replace("_"," ").title()`.
- Reconcile (linha ~576): já escolhe `valor_final` da tag acentuada — inalterado; garante valor acentuado.

### Parte B — Migração (existentes)

Novo script `scripts/migrations/reaccent_comportamentais.py` (Python, roda pelo `.venv`):
1. Abre sessão via `config`/`database` (usa `DATABASE_URL` do ambiente → RDS dev sob VPN).
2. Lê todas as personas; coleta o conjunto **distinto** de `nome` e `valor` de
   `dados.atributos_comportamentais`.
3. Chama LLM (structured) em lotes para mapear `texto → texto_acentuado`, com guarda:
   aceita só se `_norm(saida) == _norm(entrada)` (mesma palavra, só acento/caixa mudam).
4. `--dry-run`: imprime o mapa + contagem de personas afetadas. `--apply`: reescreve
   `dados` (via `row.dados = _dumps(dados)` no padrão de `repositories.py:183`) em transação,
   idempotente.
5. Reusa `_norm` (mover p/ util compartilhado ou replicar) e o cliente LLM existente.

**Verificação:** não executável neste ambiente (VPN+LLM+tokens) — usuário roda `--dry-run`
primeiro e revisa antes do `--apply`.

---

## Requirement Traceability

| ID | Story | Arquivo(s) | Status |
| -- | ----- | ---------- | ------ |
| ACC-01 | Fase 1 schema+prompt `rotulo`/valores | `schemas_v3.py`, `gerador_personas.py` | Pending |
| ACC-02 | Fase 2 schema+prompt `rotulo`/valor | `schemas_v3.py`, `gerador_personas.py` | Pending |
| ACC-03 | nome usa rotulo (fallback title) | `gerador_personas.py:351,685` | Pending |
| ACC-04 | migração dry-run/apply + dedupe | `scripts/migrations/reaccent_comportamentais.py` | Pending |
| ACC-05 | guarda anti-alucinação (`_norm` igual) | script | Pending |

---

## Tasks (atômicas)

1. **[BE] Schema** — `rotulo` em `AtributoGrupoV3` (obrigatório) e `AtributoPersonaV3` (opcional). (ACC-01/02)
2. **[BE] Prompts** — instruções de `rotulo` + valores acentuados nos dois sites (244, 645). (ACC-01/02)
3. **[BE] Montagem** — `nome` a partir de `rotulo` com fallback em 351 e 685. (ACC-03)
4. **[BE] Migração** — script `reaccent_comportamentais.py` com dedupe, guarda `_norm`,
   `--dry-run`/`--apply`, idempotente. (ACC-04/05)
5. **[Test]** — unit: fallback de nome (rotulo ausente → title); guarda anti-alucinação do script
   (mock LLM devolvendo palavra trocada → descarta). Gate típico do app.

**Gate:** `import personas_sinteticas_quali` OK; schema valida; unit verde. Geração real e
migração exigem LLM/VPN — validadas pelo usuário (dry-run + 1 grupo novo).

---

## Riscos

- **R1 — Prompt sensível:** mudar o schema/prompt v3 pode afetar a qualidade da geração; validar
  com 1 geração real antes de assumir OK.
- **R2 — Migração muta RDS dev:** rodar sempre `--dry-run` antes; transação + idempotência.
- **R3 — Alucinação do LLM na re-acentuação:** mitigado pela guarda `_norm(saida)==_norm(entrada)`.
- **R4 — Custo de tokens:** mitigado por dedupe de strings distintas (não por persona).
</content>
