---
tipo: chain
tags: [chain, procedencia, rastreabilidade, v4]
aliases: [Chain de procedência, O rastro, Procedência, De onde veio]
data: 2026-11-03
versao: v4
fontes:
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/own_models.py (orch_run_pin, orch_run_step.citations, orch_artifact, orch_llm_call)
  - apps/api-ai-squad/app/modules/orchestration/infrastructure/persistence/session_catalog.py (pins)
  - apps/api-ai-squad/app/modules/orchestration/domain/step.py (lens_citable_refs)
  - apps/api-ai-squad/app/modules/orchestration/domain/phase_artifact.py (used_methods)
  - apps/api-ai-squad/app/modules/orchestration/application/engine/phases/toolbox.py (MaterialInventory, lens_citations)
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/inputs.py
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/dentes.py (fonte_defect, e_referencia_de_dossie)
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/fontes.py
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/claims.py
  - apps/api-ai-squad/app/modules/orchestration/domain/deliverable/veredito.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/deliverable/judge.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/context_builder.py (render_chunks)
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/participant_envelope.v1.txt
  - apps/api-ai-squad/app/modules/orchestration/application/engine/prompts/session/grounding_tag.v1.txt
  - apps/api-ai-squad/app/modules/orchestration/domain/challenge_context.py
  - apps/api-ai-squad/app/modules/orchestration/application/engine/client_layer.py
  - apps/api-ai-squad/app/modules/admin/domain/acervo.py (fontes)
  - apps/api-ai-squad/docs/decisions.md (AD-27, AD-28, AD-29, AD-31, AD-35)
---
# Chain 5 · Procedência: de uma afirmação do entregável até a fonte

> [!abstract] Em uma frase
> Para uma afirmação do entregável, a v4 deixa chegar ao texto da fase de onde ela saiu, ao agente que a escreveu, aos documentos de dossiê que ele abriu e à versão exata deles, e ao prompt exato de cada chamada; o vínculo da afirmação com o trecho de origem, porém, ainda é só a marca `[fonte: ...]` escrita em prosa.

## O grafo

```mermaid
flowchart LR
  subgraph ACERVO["Acervo, com versão"]
    PIN["Versão fixada na sessão<br/>agente · método · dossiê · documento"]
  end
  subgraph LIDO["O que a lente recebeu"]
    CIT["Documentos abertos<br/>(registro do passo)"]
    MET["Métodos usados<br/>(no artefato da fase)"]
    ANX["Contexto dos anexos<br/>(cópia no run)"]
    BUS["Trechos da busca<br/>🎯 sem registro próprio"]
  end
  subgraph TEXTO["O que a lente escreveu"]
    TAG["[fonte: arquivo.md]<br/>[fonte: anexo · título]<br/>[premissa: ...]"]
    CON["Contribuição crua<br/>por agente"]
    ART["Artefato da fase"]
  end
  subgraph ENTREGA["Entregável e juiz"]
    REG["Régua de fonte:<br/>citou o que abriu?"]
    CLM["Afirmações-chave<br/>conferidas nos registros"]
    VER["Veredito"]
  end
  LOG[("Log de chamadas<br/>prompt exato · tokens")]
  PIN --> CIT
  CIT --> TAG
  BUS -.-> TAG
  TAG --> CON --> ART
  CIT --> REG
  ART --> CLM --> VER
  REG --> VER
  CON -.-> LOG
  CLM -.-> LOG
```

Nada desta chain depende do backend da Flint (AD-36 a AD-50, specs em `docs/handoff-backend/`): o que está ✅ aqui já está na develop.

## Os passos, de trás para frente

1. **A afirmação no entregável.** O [[entregavel]] é montado a partir dos artefatos das fases e das contribuições cruas de cada lente. Números e dados levam a marca que a lente escreveu: `[fonte: arquivo.md]` (documento de dossiê), `[fonte: anexo · título]` ou `[fonte: dossiê · título]` (trecho de busca), `[premissa: ...]` (estimativa).
2. **A fase de onde veio.** Cada fase fechada guarda o texto consolidado, os nomes de quem contribuiu e os métodos que cada um usou. Cada lente guarda a sua contribuição crua num passo próprio, então "quem disse o quê" não depende do texto consolidado.
3. **O que a lente leu.** O passo da lente registra os documentos de dossiê que ela **de fato** abriu (ou recebeu, na pré-injeção). É contra esse registro que o entregável confere a citação.
4. **A versão do que ela leu.** Na primeira leitura, a sessão fixa a versão de cada agente, método, dossiê e documento. Retomar ou reler a sessão lê a mesma versão.
5. **O material do cliente.** O resumo dos anexos é gravado como cópia no run, então apagar o anexo depois não muda o rastro. A camada do cliente, não: ela é lida ao vivo e a sessão não guarda qual versão usou.
6. **A régua de fonte do entregável.** Para cada `[fonte: X.md]`, o entregável classifica: **ok** (a lente abriu), **não injetada** (existe no acervo, mas ninguém abriu nesta sessão) ou **inexistente** (não existe no acervo). As duas últimas viram defeito apontado no entregável.
7. **O juiz.** Na [[verificacao]], o juiz extrai as afirmações-chave do entregável e confere cada uma contra os registros das fases (grounding). Cada item grave precisa trazer uma citação que bata com o entregável; sem ela, a acusação é rebaixada. O [[veredito]] registra também quanto do corpus foi cortado antes de o juiz olhar.
8. **O prompt exato.** Toda chamada ao modelo vira uma linha no log de chamadas, com o texto enviado, a saída, tokens e tempo, e também cada execução de ferramenta e cada embedding e rerank da busca. O mjv-admin exporta isso como relatório da sessão (ver [[consumo-de-llm]]).

## O que a v4 rastreia e o que não

| Elo | Estado | Nota |
|---|---|---|
| Versão fixada de agente, método, dossiê e documento | ✅ | `orch_run_pin`, desde a `v4_0012` |
| Versão da camada do cliente usada na sessão | 🎯 | lida ao vivo, sem fixação |
| Resumo dos anexos congelado no run | ✅ | `challenge_context` |
| Documentos de dossiê abertos por lente | ✅ | `orch_run_step.citations` |
| Trechos devolvidos por `buscar_conhecimento` | 🟡 | não entram no registro do passo; ficam só no log de chamadas (formato não verificado) |
| Métodos usados por lente | ✅ | `used_methods` no artefato da fase |
| Contribuição crua por agente, no banco | ✅ | passo `LENS` com artefato próprio; no motor antigo se perdia na retomada |
| Citação de documento de dossiê conferida | ✅ | régua de fonte do entregável |
| Citação de anexo ou de trecho de busca conferida | 🎯 | a régua só olha `[fonte: X.md]` sem espaço; `[fonte: anexo · título]` passa sem conferência |
| Documento achado pela busca e citado como `[fonte: arquivo.md]` | 🟡 | pelo código vira "fonte citada mas não injetada", porque só a abertura conta (não verificado em sessão) |
| Fonte estruturada do documento (localizador, data, evidência) | 🟡 | o acervo guarda só o texto da citação |
| Marca de origem por afirmação como dado (consultado, próprio, absorvido) | 🎯 | a marca segue em prosa |
| `chunk_id` por afirmação | 🟡 | só no motor `loop`: o participante devolve `citations` com os ids dos `<trecho>`; o motor `graph` não usa ids de trecho |
| Afirmações-chave conferidas pelo juiz | ✅ | ver [[verificacao]] |
| Prompt exato, tokens e custo por chamada | ✅ | `orch_llm_call` (AD-28) e relatório (AD-29) |

## Relações

- [[04-injecao]]: o que entrou no prompt, e portanto o que pode ser citado.
- [[02-repertorio]] e [[recorte]]: o catálogo e a abertura que geram o registro.
- [[corpus-do-cliente]] e [[anexo]]: as fontes que a busca devolve.
- [[artefato-de-fase]] e [[entregavel]]: onde o texto fica.
- [[verificacao]] e [[veredito]]: a conferência das afirmações.
- [[consumo-de-llm]]: o log de chamadas e o relatório.
- [[sessao]] e [[linhagem]]: a sessão que carrega as versões fixadas.

> [!example]- Para devs e agentes de IA
> **Versão.** `orch_run_pin(run_id, kind, version_id)`, `kind` em `expert|method|dossier|dossier_slice` (`RUN_PIN_KINDS`); a primeira carga fixa as versões expostas e `open_slice`/`open_method` leem a fixada (`_pin_of`). A busca híbrida não segue pin. `PersonalizedSessionCatalog` não fixa nada.
>
> **Leitura.** `MaterialInventory` (`opened_slices`, `opened_methods`, `missing_*`, `dropped_*`, `knowledge_queries`, `knowledge_sources`) por lente; só `opened_slices` persiste, em `orch_run_step.citations` (JSONB), pelas duas formas (`lens_citations`). `knowledge_sources` não é gravado. `lens_citable_refs(steps)` une os `LENS` `SUCCEEDED` → `deliverable_inputs(...).fontes_injetadas` (`None` quando ninguém teve material, e então a régua desliga).
>
> **Régua.** `dentes.fonte_defect(analysis, fontes_injetadas, fontes_do_acervo)`: `colher_fontes` pega toda `[fonte: X]` do dado estruturado; `e_referencia_de_dossie` aceita só `X` terminando em `.md` e sem espaço; `classifica_fonte` → `ok|nao_injetada|inexistente`. Mensagens: "fonte citada mas não injetada neste spawn", "fonte inexistente no dossiê". O acervo citável vem de `ai_crew` (`fontes.py`, `titulos_por_arquivo`), não do disco (QG-05).
>
> **Juiz.** `judge.py` (`verify_deliverable`, `ground_claims`, `GroundingCorpus` = registros das fases); `claims.py` extrai afirmações de forma determinística (`CLAIM_CAP` 10); `veredito.py` (`VerdictItem.citacao`, `citacao_confere`, `rebaixa_acusacao_sem_lastro`, `corpus_grounding_cortado`, `claims_rebaixadas_por_corte`). O veredito vai em `context["verificacao"]` do entregável.
>
> **Log.** `orch_llm_call` (`v4_0005`, `prompt` desde `v4_0006`): `operation`, `call_role` (inclusive `tool`), `input`, `prompt`, `output`, tokens, latência, `run_id`. Operações `squad_tool`, `squad_embedding`, `squad_rerank`, `squad_attachment_summary`. Relatório: `GET /squad/v1/session/{id}/llm-report` (mjv-admin, `for_client=True`, sem modelo). Ledger externo: `llm_usage_events` no api-app (AD-27). Cada passo grava `prompt_version`.
>
> **Motor `loop`.** `render_chunks` entrega `<trecho id="<chunk_id>" dossie=… secao=…>`; o envelope exige `citations` com esses ids. Não foi verificado se o motor confere os ids devolvidos contra os entregues.
>
> **Fonte autorada.** `sources_v2 = [{"ref": s}]` (`admin/domain/acervo.py`): a `Fonte` estruturada do motor antigo (`localizador`, `tipo`, `data`, `capturado_em`, `evidencia_id`) não tem caminho de escrita na v4.
