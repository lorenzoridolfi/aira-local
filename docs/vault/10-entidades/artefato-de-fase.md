---
tipo: entidade
tags: [execucao, artefato, v4]
aliases: [Artefato de fase, Artefato, Registro da fase, Trilho, Contribuição, PhaseArtifactContent, orch_artifact]
data: 2026-11-02
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/domain/phase_artifact.py
  - apps/api-ai-squad/app/modules/orchestration/domain/artifact.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_text.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_plan.py
  - apps/api-ai-squad/app/modules/orchestration/domain/session_stream.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/service.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/inputs.py
  - apps/api-ai-squad/docs/decisions.md (AD-24, AD-25, AD-30)
---

# Artefato de fase

> [!abstract] Em uma frase
> O artefato de fase é o registro que uma fase deixa quando fecha: o texto consolidado do que os especialistas produziram, com quem contribuiu, quantos responderam de fato e quais métodos usaram. É o que a pessoa lê na aba Arquivos e o que as fases seguintes recebem como insumo.

## Para que serve

Cada fase de uma [[sessao|sessão]] produz um documento. Ele serve a três leitores:

- **A pessoa**, que acompanha a sessão fase a fase na aba Arquivos e, numa fase marcada para validação, aprova ou ajusta esse documento.
- **As fases seguintes**, que recebem os artefatos anteriores como insumo (o "prior"): a anterior inteira, as mais antigas resumidas; a síntese recebe as três últimas inteiras.
- **O [[entregavel|entregável]] e a [[verificacao]]**, que estruturam o resultado a partir dos artefatos e conferem se o que o entregável afirma tem lastro neles.

## Como funciona

### Da contribuição ao artefato

```mermaid
flowchart LR
  L1[lente 1] --> C{consolidação da fase}
  L2[lente 2] --> C
  L3[lente 3] --> C
  C -->|synthesize| A1[orquestrador reescreve num registro novo]
  C -->|record| A2[cabeçalho do orquestrador + contribuições na íntegra]
  C -->|none| A3[contribuições juntadas como vieram]
  A1 --> ART[(artefato da fase)]
  A2 --> ART
  A3 --> ART
```

A **contribuição** é o que um especialista entrega numa fase (um passo `LENS`, ou um `TURN` no debate). O **artefato** é a fase inteira, consolidada. As contribuições continuam gravadas, cada uma no seu [[passo]], então "quem disse o quê" não depende do texto consolidado preservar os nomes. Nas fases só do [[orquestrador]] (enquadramento, síntese) não há contribuições: o artefato é o texto dele.

### O que o artefato guarda

| Campo | O que diz |
|---|---|
| texto | o registro consolidado, em markdown |
| forma de interação | o slug da primitiva da fase |
| contribuintes | os nomes de quem alimentou a fase |
| respostas ok / esperadas | quantos especialistas responderam de verdade, de quantos convocados |
| fase ok | se a chamada do orquestrador (consolidação, síntese, debate) deu certo |
| métodos usados | por contribuinte, os [[metodo|métodos]] que cada lente de fato abriu ou recebeu; quem não usou nenhum fica de fora |

Os números separam uma fase plena de uma parcial: uma fase com 3 de 4 respostas, ou com a consolidação falhada, está degradada mesmo que o texto pareça completo. Essa conta alimenta o aviso de degradação do entregável.

### O ajuste do gate

Quando a fase pausa e a pessoa aprova com um ajuste, o ajuste não reescreve o artefato. Ele fica guardado ao lado, e as fases seguintes recebem o texto da fase seguido de um bloco "Ajuste do facilitador (substitui o acima)". Ver [[validacao-humana]].

### O nome do trilho

A fase pode declarar um nome de artefato (por exemplo `04-refinamento`). O entregável usa esse nome no cabeçalho do material que a verificação confere e nas âncoras de fonte; sem ele, usa a chave da fase.

## O que a pessoa vê na tela

Na sala, cada fase fechada aparece na aba **Arquivos** com o nome da fase, o texto e a legenda de autores. Os campos de saúde (respostas ok de esperadas, fase ok) e os métodos usados chegam ao front no acompanhamento ao vivo; o que a sala faz com cada um não foi conferido nesta nota. O entregável mostra o aviso de degradação quando a sessão saiu parcial.

## Limites de hoje

| O quê | Estado |
|---|---|
| Artefato consolidado por fase, com autores e contagem de respostas | ✅ |
| Contribuições cruas preservadas por passo | ✅ (resolveu a perda do motor antigo na retomada) |
| Métodos usados por contribuinte | ✅ |
| Consolidação `transpose` (reagrupar por unidade, em código) | 🟡 reconhecida, mas roda como `synthesize` |
| Lacuna declarada (`closure`: por que a fase não cumpriu, e por quem) | 🪦 do motor antigo; a v4 não tem o campo |
| Recibo por contribuição para o cliente (quem, quando, método, custo, resumo) | 🎯 os dados estão nos passos; não há tela nem nome |

## Relações

- [[passo]]: onde o artefato é gravado (o passo `PHASE`) e onde estão as contribuições.
- [[fase]]: declara a consolidação e o nome do trilho.
- [[orquestrador]]: quem consolida.
- [[contrato-de-fase]]: o que a fase deveria entregar.
- [[entregavel]], [[verificacao]]: quem lê os artefatos no fim.
- [[04-injecao]]: como o artefato entra no insumo das fases seguintes.
- [[05-procedencia]]: o artefato é o corpus da ancoragem.

> [!example]- Para devs e agentes de IA
> **Domínio.** `domain/phase_artifact.py`: `PhaseArtifactContent{text, primitive, contributors, contributors_ok, contributors_total, phase_ok, used_methods}`; `to_json`/`from_json` (lê só as chaves conhecidas; `designated_methods` antigo é descartado, AD-30). Nunca leva provedor, modelo, tokens, custo nem prompt (LG-52).
>
> **Banco.** `ai_crew.orch_artifact{id, run_id, step_id, content_type, content JSONB, size_bytes, created_at}`; o passo `PHASE` (`workflow_step_key` = fase, `SUCCEEDED`) aponta por `artifact_id`. O mesmo `orch_artifact` guarda o conteúdo dos passos `LENS` (`{text, ok, agent_name, role, seat_key, methods}`), `TURN` (`{text, ok, agent_name, role, round, round_index, seat_key}`), da convocação, da pergunta do gate e do `DELIVERABLE`. No `loop`, guarda a saída de cada `TASK`.
>
> **Consolidação** (`service.consolidate`): `ConsolidateMode` de `squad_phase.consolidate` por `parse_consolidate` (nulo, vazio, desconhecido ou `transpose` → `synthesize`). `none` → `compile_record(contribuições)` sem chamada; `record` → `record_artifact(cabeçalho, contribuições)`. Contribuintes em ordem do plano (`_seated`), nunca na ordem de chegada das lentes paralelas.
>
> **Prior** (`domain/session_text.py`): `compose_prior` com `direct_for(primitive)` = 3 na `synthesis` (`PRIOR_DIRECT_SYNTHESIS`), 1 nas demais; `PRIOR_DIRECT_MAX_CHARS` 8000, `PRIOR_SUMMARY_MAX_CHARS` 3500; ajuste do gate por `with_adjustment` com o cabeçalho `ADJUSTMENT_HEADING`. O briefing de consolidação é o texto da primeira fase fechada.
>
> **Stream.** Frame `phase` = `phase_data(SessionPhase)` com `contributors_ok`, `contributors_total`, `phase_ok`, `used_methods`; `phase_id`/`name` vêm do plano.
>
> **Trilho.** `PhaseSpec.artifact` = `squad_phase.artifact` (vazio → `None`, consumidores caem na chave da fase).
