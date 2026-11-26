# aira-persona-domain-layer

Lambda Layer (Python 3.13 / **arm64**) com o código de **domínio** da geração
de personas, compartilhado entre as lambdas `aira-persona-orchestration` e
`aira-persona-generate`. Código-fonte próprio (portado da
`api-personas-sinteticas-quali`), não dependências de terceiros.

## O que vem no layer

| Módulo | Origem (portado de) | Status |
| --- | --- | --- |
| `camada_psicografica.py` (`CamadaPsicografica`: construtor, `_llm_chat`, `_llm_structured`, `_parse_json_response`, `_strict_response_format`, `_is_responses_api_model`, `perfil_voz`, `criar_narrativa`, `gerar_personalidade_e_axiomas`, `gerar_conhecimento_e_ignorancia`, `gerar_ancoras_e_hierarquia_midia`, `gerar_resumo_persona`, `gerar_prompt_simulacao`) | `apps/api-personas-sinteticas-quali/camada_psicografica.py` | ✅ Portado (T3 + T4b) |
| `schemas_personas.py` (subconjunto V3: `RespostaTimelineV3`, `PersonalidadeEAxiomasV3`, `AnaliseConhecimentoEIgnoranciaV3`, `AncorasEHierarquiaMidiaV3`, `GerarResumoV3` e dependências) | `apps/api-personas-sinteticas-quali/schemas_personas.py:460-676` | ✅ Portado (T4b) |
| `llm_provider.py` (`get_llm_provider`, `is_reasoning_model`, resolução de provider/model direto de env vars, sem `Depends` do FastAPI) | `apps/api-personas-sinteticas-quali/infra/llm_client.py` | ✅ Portado (T3) |
| `gerador_personas.py` (`gerar_perfis_basicos`) | `apps/api-personas-sinteticas-quali/gerador_personas.py` | ✅ Portado (T4) |
| `persona_worker.py` (`construir_persona`) | `apps/api-personas-sinteticas-quali/services/persona.py` (`_worker_persona`) | ✅ Portado (T4) |
| `redis_job_store.py` (`criar_plano`, `atualizar_progresso_persona`, `salvar_dados_persona`, `decrementar_pendentes`) | novo (lado de escrita das lambdas) | ⏳ T5 |

### Corte entre T3 e T4b dentro de `camada_psicografica.py`

`CamadaPsicografica` no `api-personas-sinteticas-quali` original mistura dois
níveis de responsabilidade na mesma classe:

1. **Motor genérico de chamadas LLM** (construtor, `_llm_chat`,
   `_llm_structured` e helpers de structured output) — portado em T3. Não
   depende de nenhum dado de persona específico; só de `client`/`model`.
2. **Métodos de alto nível por etapa** (`criar_narrativa`,
   `gerar_personalidade_e_axiomas`, `gerar_conhecimento_e_ignorancia`,
   `gerar_ancoras_e_hierarquia_midia`, `gerar_resumo_persona`,
   `gerar_prompt_simulacao`, `perfil_voz`) — estes usam o motor acima (via
   `self._llm_structured`/`self._llm_chat`) mas são específicos de cada
   passo da construção de persona. **Portados para a mesma classe pela task
   T4b**, junto com as constantes/helpers de módulo que `perfil_voz` e o
   import lazy de `persona_worker.construir_persona` exigem em runtime
   (`_FILLERS`, `_HEDGERS`, `_ESTILOS_ABSTRACAO`, `_MOTIVACOES`,
   `_normalizar_faixa`/`_normalizar_esc`/`_normalizar_gen`,
   `RandomizationUtil`, `generate_psychological_profile`) e o novo
   `schemas_personas.py` (porte parcial e fiel dos 5 `response_model` V3
   usados por esses métodos).

Ou seja: `python/camada_psicografica.py` já existia após T3 (só o motor), e
T4b **estendeu** a mesma classe `CamadaPsicografica` com os métodos de
etapa — sem criar um arquivo/classe novo para isso.

> **✅ Gap resolvido (T4b, 2026-07-03):** a task T4 havia portado
> `persona_worker.construir_persona` mockando `CamadaPsicografica` por
> completo nos testes, sem portar os métodos de etapa que ela chama (ver
> histórico do MR) — resultado: `construir_persona` lançaria
> `AttributeError`/`ImportError` em runtime real, pois `perfil_voz`,
> `criar_narrativa`, `gerar_personalidade_e_axiomas`,
> `gerar_conhecimento_e_ignorancia`, `gerar_ancoras_e_hierarquia_midia`,
> `gerar_resumo_persona`, `gerar_prompt_simulacao` (e as constantes/helpers
> de módulo usados por eles) não existiam neste layer. A task **T4b** portou
> os 7 métodos (cópia fiel de `apps/api-personas-sinteticas-quali/camada_psicografica.py`
> — mesmos prompts, mesma temperatura, mesmo `response_model`) e os schemas
> V3 necessários (`schemas_personas.py` novo neste layer). Um teste de
> integração (`tests/test_camada_psicografica_etapas.py::test_persona_worker_construir_persona_com_camada_real_sem_attributeerror`)
> executa `persona_worker.construir_persona` com uma `CamadaPsicografica`
> REAL (só o client OpenAI de baixo nível é mock) para provar que a
> superfície completa existe. Gap fechado — `construir_persona` funciona de
> ponta a ponta com a classe real.

## Dependência: este layer NÃO é autossuficiente

Este layer **não traz nenhuma dependência de terceiros própria**. O código de
domínio acima importa `openai`, `pydantic` e `redis` — por isso, **toda função
Lambda que usar este layer precisa também ter o `aira-deps-layer` anexado**
(na mesma `Layers:` do `template.yaml`), que é quem fornece esses pacotes de
terceiros. As duas lambdas de persona (`aira-persona-orchestration` e
`aira-persona-generate`) levam os **2 layers** simultaneamente.

## Build e deploy

Como não há `requirements.txt` próprio (só código-fonte), o build não precisa
instalar nada — basta empacotar o diretório `python/`:

```bash
cd apps/microservices/layers/aira-persona-domain-layer

sam build

sam deploy --guided \
  --stack-name aira-persona-domain-layer-dev \
  --parameter-overrides Environment=dev \
  --capabilities CAPABILITY_IAM \
  --resolve-s3
```

O stack exporta o ARN da versão como `aira-persona-domain-layer-arn-<env>`.

## Como uma Lambda usa o layer

Em qualquer `template.yaml` de função, referencie os dois ARNs exportados
(este layer + `aira-deps-layer`):

```yaml
Globals:
  Function:
    Runtime: python3.13
    Architectures: [arm64] # deve bater com os layers (arm64)

Resources:
  PersonaGenerateFunction:
    Type: AWS::Serverless::Function
    Properties:
      # ...
      Layers:
        - !ImportValue
            "Fn::Sub": "aira-deps-layer-arn-${Environment}"
        - !ImportValue
            "Fn::Sub": "aira-persona-domain-layer-arn-${Environment}"
```

A função então importa normalmente (`from camada_psicografica import
CamadaPsicografica`, `from redis_job_store import criar_plano`, etc.).

> **Atenção:** a arquitetura da função (`Architectures`) precisa ser **arm64**,
> igual à dos dois layers.
