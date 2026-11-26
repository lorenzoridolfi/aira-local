## O que é

Fecha as 4 condições que mantinham o quality gate do `Aira-Plataform-Dev-Api-Personas-Sinteticas-Quali` em **ERROR** (escopo *overall*).

| Condição | Antes | Depois (medido) |
|---|---|---|
| `coverage` | 67,6 % ❌ | **85,9 %** ✅ |
| `software_quality_high_issues` | 5 ❌ | **0** ✅ |
| `new_software_quality_high_issues` | 1 ❌ | **0** ✅ |
| `security_hotspots_reviewed` | 0,0 % ❌ | métrica ausente ✅ |

As outras 11 condições já estavam verdes e continuam verdes.

## A causa que não era óbvia

O buraco de cobertura **não era falta de teste**. Os 16 arquivos de `tests/integration/` são, sem exceção, `pytestmark = pytest.mark.pg`, e o `buildspec.yml` media cobertura com `-m "not pg"` incondicional — 78 dos 398 testes eram descartados justamente no passo que alimenta o Sonar. A mesma suíte, com um Postgres disponível, mede 86 %.

O efeito colateral é pior que o número: como o CI **nunca** executava esses 78 testes, dois deles apodreceram em silêncio (o `_HEAD` literal do Alembic e o shape de `resultados` sem os `atributos_*`). Ambos corrigidos aqui — em ambos o código de produção estava certo e a asserção é que ficou para trás.

## Como está resolvido

**CI (2 commits).** O `pre_build` sobe um `postgres:16-alpine` efêmero com `POSTGRES_HOST_AUTH_METHOD=trust` (banco morre com o container — sem string com forma de credencial no repo), espera com `pg_isready` (não `sleep` fixo) e exporta `PERSONAS_QUALI_TEST_DB` + `DATABASE_URL`. O `test-coverage.mjs` escolhe o filtro pela presença da variável e **imprime o modo escolhido**.

- Sem banco, o dev local continua rodando `-m "not pg"` como sempre.
- Se o banco não subir no CI, degrada para cobertura parcial **com aviso explícito** e o build **segue** — não é `exit 1`. Derrubar `pre_build` por qualidade é o modo de falha do build `e31291ce`, e a política deste arquivo é que qualidade nunca derruba deploy. Esse caminho foi exercitado de verdade: o `docker pull` falhou numa das tentativas e degradou como desenhado.
- A guarda anti-RDS subiu para o script e roda **antes** de qualquer teste — o fixture `prepared_db` faz `DROP SCHEMA personas CASCADE` e `TRUNCATE public.users`.
- `sonar.qualitygate.wait` continua ausente. `sonar-buildspec-check --target=api-personas`: 11/11 OK.

**S3776 (4 commits).** As 5 funções decompostas em unidades nomeadas, sem mudança de comportamento: `openai_client.structured` (CC 34 — a única no *new code period*, por isso veio primeiro), `entrevista_service._processar_uma_persona` (36), `sintese_service._sintetizar_events` (28) e `gerar_entrevista_stream` (16), `sse._wrap` (21).

Invariantes preservados e agora **escritos** onde vivem: o `done` da fase de geração continua engolido (repassá-lo faria o front encerrar no meio); a task pendente do SSE nunca é cancelada por timeout (`wait_for` mataria o gerador no meio de uma chamada LLM longa); os `except Exception: pass` do prompt são cache de conveniência, não erro engolido por descuido.

**Hotspots (1 commit).** Os 7 `S2245` vinham todos de `camada_psicografica.py`, sorteando traços Big Five de personas sintéticas — sem segredo, token ou decisão de acesso. Suprimidos por regra dirigida à regra **e** ao arquivo.

Não foi "marcar como SAFE" no painel porque **não está disponível**: `api/hotspots/show` devolve `canChangeStatus: false` para o token do time (permissões globais `provisioning` + `scan`, sem *Administer Security Hotspots*). Não foi `secrets.SystemRandom()` porque `test_prompt_simulacao_caracterizacao.py` faz `random.seed(20260804)` para congelar um golden, e `SystemRandom.seed()` é no-op — o golden viraria flaky.

## ⚠️ O que a revisão deve olhar com atenção

A primeira versão do commit de hotspots acrescentou um **segundo** `sonar.issue.ignore.multicriteria=` no fim do `sonar-project.properties`. Em `.properties` chave repetida não soma — a última vence, e a declaração anterior (`corpusFala`, que suprime `S1192` no corpus linguístico) foi desligada **sem nenhum aviso do scanner**. O resultado seria trocar 5 issues HIGH por 10, mantendo o gate em ERROR por outra causa.

Quem pegou foi o A/B no SonarQube local em projeto virgem — nem a suíte, nem o `sonar-buildspec-check`, nem a leitura do diff mostram isso. Agora é uma lista única (`corpusFala,pseudoRandomPersona`) com o aviso escrito no ponto do arquivo onde a próxima pessoa vai editar.

## Verificação

Executada do zero, na sequência exata do `pre_build`, contra um Postgres **novo e vazio**:

```
gate full     398 passed, 0 failed
gate quick    320 passed, 78 deselected
cobertura     TOTAL 5280 stmts, 745 miss -> 86%
sonar local   0 issues HIGH, 0 hotspots, 0 bugs, 0 vulnerabilidades, dup 0,0%
```

O baseline local reproduziu o painel statement a statement (1690/5218 = 67,6 %) **antes** de qualquer mudança — é o que dá confiança na previsão. Detalhe em `.specs/features/sonar-api-personas-overall/verificacao.md`.

Três coisas só a primeira análise remota confirma: o recorte de `new_code` (`PREVIOUS_VERSION` — refactor amplo pode fazer código existente entrar na janela), a porta 5432 dentro do agente CodeBuild, e o tempo de boot do Postgres sob carga.

## Achado FORA do escopo — não corrigido aqui

`sintese_service` grava `str(e)` da exceção da LLM dentro do texto da síntese, que é **persistido e devolvido ao cliente**:

- `_sintetizar_bloco` → `f"Erro ao gerar síntese: {str(e)}"`
- `_sintetizar_pergunta` → `f"Erro: {str(e)}"`

Exceção de SDK OpenAI/Azure costuma trazer endpoint, deployment e nome de modelo. Comportamento **preservado de propósito** — misturar uma correção de exposição num commit de refactor esconderia as duas coisas. Candidato a onda própria, e a varredura deve cobrir a superfície inteira, não só estes dois pontos.
