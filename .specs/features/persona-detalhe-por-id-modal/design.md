# Design — Detalhe da persona por id no modal

## Arquitetura

```
PersonaExplorerModal (web)
  └─ clique na persona (UUID) ──▶ personasApi.fetchPersona(token, id)
                                    GET /personas/{id}
                                      └─▶ api-gateway (proxy puro, /personas → upstream)
                                            └─▶ api-personas  GET /{persona_id}
                                                  obter_persona(id, user_id)
                                                    └─ _perfil_from_dados(dados, ...)  ← NOVO mapper
                                                         └─▶ PersonaDetalheResponse (DTO/contrato)
  ◀── PersonaProfile (== contrato) ── render ProfileContent / PersonaProfileSections
```

Decisão (D1): o mapeamento snake_case-aninhado → contrato é **no backend**, em um mapper único
`_perfil_from_dados` (db.py), espelhando o padrão já existente de `_resumo_fields`. O endpoint ganha
`response_model=PersonaDetalheResponse`. O front consome o contrato direto.

## Contrato (PersonaDetalheResponse ≙ PersonaProfile)

Nomes de campo do contrato = nomes do `PersonaProfile` (camelCase). Backend monta esse shape.

Topo: `id: str` (UUID), `clusterId?: str` (= `grupo`), `nome`, `idade`, `sexo`, `classe`,
`escolaridade`, `estadoCivil`, `filhos`, `profissao`, `cidade`, `resumo`, `bairro`, `cargo`,
`rendaFamiliar`, `idadeFilhos`, `identity?`, `fraseAxioma?`, `badges?`, `resumoDemografico?`,
e os blocos `narrativa`, `personalidade`, `axiomas`, `conhecimento`, `consumo?`, `comportamento?`,
`psicologia?`, `b2b?`.

> **RNF-01:** `PersonaProfile.id` muda de `number` → `string`. Ajustar consumidores (seleção no
> modal, `key`, `initialUserId`, etc.). Mapear ripple na execução (R2).

## Tabela de mapeamento `dados` → contrato

Caminhos relativos a `dados`. `ic = identidade_completa.identity_core`. Acesso defensivo (`.get`),
default `None`/`[]`. ✅ origem confiante · ⚠️ origem incerta (manter opcional, **não inventar**).

### Cabeçalho
| Campo contrato | Origem em `dados` | |
|---|---|---|
| `id` / `nome` / `criado_em` | colunas da row (`p.id`, `p.nome`, `p.criado_em`) | ✅ |
| `clusterId` | `p.grupo` (coluna) ou `nome_grupo` | ✅ |
| `idade` | `perfil_basico.idade` ∥ `ic.demographics.idade` | ✅ |
| `sexo` | `perfil_basico.genero` ∥ `ic.demographics.genero` | ✅ |
| `profissao` | `perfil_basico.profissao` ∥ `ic.demographics.socioeconomico.ocupacao` | ✅ |
| `cidade` | `perfil_basico.cidade` ∥ `ic.demographics.localizacao.cidade` | ✅ |
| `fraseAxioma` | `resumo_persona.identidade` | ⚠️ (UI já tem fallback p/ ausência) |
| `identity` | `resumo_persona.identidade` | ✅ |
| `resumo` | `resumo_persona.resumo_narrativo` ∥ `narrativa.resumo` | ✅ |
| `resumoDemografico` | `resumo_persona.resumo_demografico` | ✅ |
| `badges` | — sem origem óbvia em `dados` | ⚠️ deixar ausente → UI cai no fallback fixo (sexo/classe/escolaridade/estadoCivil/filhos) |

### Demografia
| Campo | Origem | |
|---|---|---|
| `escolaridade` | `socioeconomico.escolaridade` ∥ `.nivel_educacional` | ✅ |
| `cargo` | `socioeconomico.cargo` | ✅ |
| `classe` | `socioeconomico.classe_social` | ✅ |
| `rendaFamiliar` | `socioeconomico.renda_familiar` | ✅ |
| `bairro` | `localizacao.bairro` | ✅ |
| `estadoCivil` | `contexto_familiar.estado_civil` ∥ `demographics.estado_civil` | ✅ |
| `filhos` | `contexto_familiar.numero_filhos` ∥ `demographics.numero_filhos` | ✅ |
| `idadeFilhos` | — sem origem óbvia em `dados` | ⚠️ opcional, default `""` |

### comportamento (ganhos/dores/necessidades) — `psicologia` flat
| Campo | Origem | |
|---|---|---|
| `comportamento.ganhos` | `ic.demographics.ganhos` ∥ `perfil_basico.ganhos` | ✅ |
| `comportamento.dores` | `...dores` | ✅ |
| `comportamento.necessidades` | `...necessidades` | ✅ |
| `comportamento.resumo` | `resumo_persona.resumo_comportamento` | ✅ |
| `psicologia.tensaoCentral` | `resumo_persona.tensao_central` | ✅ |
| `psicologia.objetivosMotivacoes` | `resumo_persona.objetivos_motivacoes` | ✅ |
| `psicologia.vulnerabilidadesMedos` | `resumo_persona.vulnerabilidades_medos` (array→string) | ✅ |

### narrativa
| Campo | Origem (`ic.narrative_bio` salvo onde indicado) | |
|---|---|---|
| `narrativa.resumo` | `resumo_persona.resumo_narrativo` ∥ `narrativa.resumo` | ✅ |
| `narrativa.expressaoComunicacao` | `resumo_persona.expressao_comunicacao` | ✅ |
| `narrativa.detalhesHumanizadores` | `resumo_persona.detalhes_humanizadores` (array→string) | ✅ |
| `narrativa.statusAtual` | `narrative_bio.status_atual` | ✅ |
| `narrativa.timeline[]` | `narrative_bio.timeline[]` → `{ano, eventoTipo:evento_tipo, descricao, impacto:impacto_emocional}` | ✅ |
| `narrativa.relacionamentos[]` | `narrative_bio.relacionamentos_importantes[]` → `{nome, relacao, dinamica}` | ✅ |
| `narrativa.geracao` | `narrative_bio.contexto_cultural.geracao` | ✅ |
| `narrativa.referenciasCulturais` | `narrative_bio.contexto_cultural.referencias` | ✅ |

### personalidade
| Campo | Origem (`ic.psychometrics`) | |
|---|---|---|
| `personalidade.ocean.{openness,...,neuroticism}` | `psychometrics.ocean_big_five.*` | ✅ |
| `personalidade.resumo` | `resumo_persona.resumo_personalidade` | ✅ |
| `personalidade.tomBase` (legado) | `psychometrics.estilo_comunicacao.tom_base` | ✅ |
| `personalidade.estiloDecisao` (legado) | `psychometrics.tomada_decisao.estilo` | ✅ |
| `personalidade.toleranciaRisco` (legado) | `psychometrics.tomada_decisao.tolerancia_risco` | ✅ |
| `personalidade.racionalidade` (legado) | `psychometrics.tomada_decisao.racionalidade` | ✅ |
| `personalidade.comunicacao` (legado) | `psychometrics.estilo_comunicacao.qualia` | ✅ |
| `personalidade.valoresSchwartz` (legado) | `psychometrics.valores_schwartz` | ✅ |

### axiomas
| Campo | Origem (`ic.axioms`) | |
|---|---|---|
| `axiomas.visaoMundo` | `axioms.declaracao_visao_mundo` | ✅ |
| `axiomas.valoresCentrais` | `axioms.valores_centrais` | ✅ |
| `axiomas.antiValores` | `axioms.anti_valores` | ✅ |
| `axiomas.principiosEticos` | `axioms.principios_eticos` | ✅ |
| `axiomas.prioridadesVida` | `axioms.prioridades_vida` | ✅ |
| `axiomas.resumo` | — sem origem óbvia | ⚠️ opcional |

### conhecimento
| Campo | Origem (`ic.knowledge_domain`) | |
|---|---|---|
| `conhecimento.expertTopics` | `knowledge_domain.expert_topics` | ✅ |
| `conhecimento.intermediateTopics` | `knowledge_domain.intermediate_topics` | ✅ |
| `conhecimento.ignorantTopics` | `knowledge_domain.ignorant_topics` | ✅ |
| `conhecimento.velocidadeAprendizado` | `knowledge_domain.learning_velocity` | ✅ |
| `conhecimento.conscienciaMarca` | `knowledge_domain.nivel_consciencia_marca` | ✅ |
| `conhecimento.pontos` (obrigatório no tipo) | — sem origem óbvia (badges curtas) | ⚠️ default `[]` |

### consumo / B2B
| Campo | Origem | |
|---|---|---|
| `consumo.resumo` | `resumo_persona.resumo_consumo` | ✅ |
| `b2b.caracteristicasEmpresa` | `ic.demographics.caracteristicas_empresa` | ✅ (B2B) |
| `b2b.responsabilidadesProfissionais` | `...responsabilidades_profissionais` (array→string/join) | ✅ (B2B) |
| `b2b.processoDecisao` | `...processo_decisao` | ✅ (B2B) |
| `b2b.exposicaoRisco` | `...exposicao_risco` | ✅ (B2B) |
| `b2b.ambicaoEvolucao` | `...ambicao_evolucao` | ✅ (B2B) |

> `b2b` só presente quando `tipo_publico == "B2B"` e ≥1 campo preenchido (UI já condiciona render).

## Mudanças por arquivo

### Backend — `apps/api-personas-sinteticas-quali`
- `db.py`: novo `_perfil_from_dados(dados, *, id_, nome, criado_em, grupo) -> dict` com a tabela acima
  (defensivo). `obter_persona` retorna `_perfil_from_dados(...)` em vez do dict cru.
- `schemas_personas.py`: novo `PersonaDetalheResponse` (BaseModel) com os blocos do contrato (campos
  incertos `Optional`).
- `routes/personas.py`: `@router.get("/{persona_id}", response_model=PersonaDetalheResponse)`.
- `services/persona.py`: inalterado (continua delegando; 404 preservado).

### Frontend — `apps/web`
- `features/users/types.ts`: `PersonaProfile.id: string`; garantir campos do contrato.
- `features/synthetic-users/components/PersonaExplorerModal.tsx`: seleção por UUID; ao selecionar,
  buscar detalhe por id (novo hook), com estados loading/erro no painel principal. `selectedUserId`
  e `initialUserId` → `string`.
- `features/synthetic-users/hooks/use-personas.ts`: novo `usePersonaDetalhe(id?: string)` usando
  `useFetch('/personas/{id}')` (ou `personasApi.fetchPersona`) com guarda de id nulo.
- Consumidores de `PersonaProfile.id`/`initialUserId` como número: ajustar (R2).

## Estratégia de fetch
- Lazy por seleção: ao clicar, dispara fetch do id; cache simples por id no modal evita refetch ao
  voltar à mesma persona. Sidebar permanece alimentada pela lista existente (resumo) — fora de escopo.

## Testes
- Backend (pytest): teste de `_perfil_from_dados` com um `dados` representativo (feliz) e com `dados`
  vazio/parcial (defensivo) → contrato válido sem exceção.
- Web (vitest): teste do service/hook `fetchPersona` (mock de fetch) retornando o contrato e do
  estado de loading/erro do modal.

## Gate checks
- Quick: `cd apps/api-personas-sinteticas-quali && pytest` · `cd apps/web && pnpm test`
- Build: `pnpm typecheck`
</content>
