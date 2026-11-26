# Crew Lambda

Projeto autônomo que recebe sessões Crew por SQS e as executa em Lambda. No
ambiente local, MiniStack fornece SQS, Lambda e RDS; PostgreSQL armazena os
registros de negócio, os leases idempotentes e os checkpoints do LangGraph.

Este diretório pode ser copiado integralmente para outro repositório. Nenhum
arquivo, import ou comando depende do projeto de origem.

O procedimento operacional completo está em
[`docs/OPERATIONS.md`](docs/OPERATIONS.md).

## Arquitetura local

```text
produtor -> SQS -> event source mapping -> Lambda Crew
                                            |-> PostgreSQL: sessões e artefatos
                                            |-> PostgreSQL: leases de execução
                                            |-> PostgreSQL: checkpoints LangGraph
                                            `-> outbox -> SQS de saída por sessão
SQS -> DLQ após três entregas sem sucesso
```

O processamento usa lote unitário e `ReportBatchItemFailures`. Cada
`request_id` possui um lease com proprietário e expiração. Uma entrega
concorrente não executa o mesmo pedido; uma entrega posterior pode recuperar um
lease expirado e retomar o grafo pelo `thread_id` persistido.

## Requisitos

- Python 3.13;
- `uv`;
- Docker com Docker Compose;
- acesso ao socket Docker para o RDS do MiniStack.

## Preparação

As operações frequentes no host Linux são encapsuladas por `scripts/linux.py` e
configuradas em `linux-development.json`. Execute sempre a partir da raiz deste
projeto exportável:

```bash
uv run python scripts/linux.py all --config linux-development.json
```

As operações também podem ser executadas separadamente com `sync`, `bootstrap`,
`build`, `provision`, `test` e `real-llm`. A sincronização usa `rsync` sem `--delete`, exclui
ambientes, caches, builds e `.env`, e nunca substitui a configuração secreta do
host Linux.

O ambiente Linux mantém `.env.enc.azure` na raiz do projeto e a chave externa em
`/home/lorenzo/keys/openai.key`. O Compose monta ambos somente para leitura em
`/run/crew-vault`. O ZIP não contém o vault, a chave nem valores de credenciais.

`lambda-build.json` declara a versão do Python, a plataforma Linux, os diretórios
de entrada e trabalho, os caminhos dos artefatos e os limites oficiais do pacote:
`52428800` bytes (50 MiB) para o ZIP enviado diretamente ao Lambda e `262144000`
bytes (250 MiB) para o conteúdo descompactado total. O build instala no staging
somente as dependências de runtime travadas em `uv.lock`, usando exclusivamente
wheels compatíveis com a plataforma configurada. O ZIP é reproduzível, validado
contra ambos os limites e publicado em `dist/crew-lambda.zip` com manifesto SHA-256.

`linux-development.json` também declara o PATH remoto herdado pelo build, sem
depender de shell interativo ou configuração de login. `ministack.json` declara
os recursos operacionais locais: classe e armazenamento
do RDS, visibility timeout e redrive da fila, role, timeout e memória da função,
tamanho do lote, timeout de readiness e endpoint MiniStack visto pelos workers.

O provisionador é idempotente e executa, nesta ordem:

1. valida ZIP e manifesto;
2. cria ou localiza a instância PostgreSQL no RDS do MiniStack;
3. aplica cada `migrations/*.sql` uma vez e configura o `PostgresSaver`;
4. cria DLQ, fila SQS de entrada e fila SQS de saída conforme `ministack.json`;
5. cria ou atualiza a função Lambda;
6. cria ou atualiza o event source mapping com lote 1 e resposta parcial.

As configurações obrigatórias estão em `.env.example`. Se o RDS não usar a
primeira porta local (`15432`), ajuste `CREW_DATABASE_URL` em `.env` para a porta
impressa pelo provisionador antes de executar os testes integrados.

## Envio local

```bash
uv run python scripts/send_session.py \
  --squad-id technical-incident-triage \
  --challenge "Descrição do desafio" \
  --step-limit 25
```

`request_id`, `session_id` e `thread_id` são UUIDs independentes. Podem ser
fornecidos explicitamente ao comando para repetir uma entrega ou correlacionar
uma execução.

## Verificação

Testes determinísticos, sem serviços locais:

```bash
uv run python -m pytest -q -m "not integration"
```

Os oito testes de aceitação com Azure OpenAI real são sempre excluídos da
execução padrão. Sua execução exige simultaneamente a seleção exata do marcador
e a opção de consumo explícito:

```bash
uv run python scripts/linux.py real-llm --config linux-development.json
```

O comando inicia um runner Compose com o vault e a chave montados somente para
leitura e executa cada teste coletado uma vez. Usar apenas `-m real_llm` mantém
esses testes ignorados; usar apenas `--run-real-llm` é rejeitado. A suíte padrão e a suíte MiniStack usam
`ScriptedChatModel` e não chamam Azure. A suíte opt-in cobre resposta estruturada,
progressive disclosure de skill, workflow completo pelo boundary Lambda,
aplicação do dossier, matriz de avaliação, evidência insuficiente, revisão
dirigida e referências do facilitador.

Validação completa obrigatória contra o MiniStack provisionado:

```bash
uv run python scripts/linux.py test --config linux-development.json
```

Os testes de integração não são ignorados quando MiniStack ou PostgreSQL estão
ausentes: eles falham com a configuração faltante ou conexão recusada. Eles
validam os recursos SQS/Lambda/RDS, o event source mapping, as tabelas de
negócio/checkpoint, aquisição e recuperação de leases, execução completa do
workflow com modelos determinísticos, idempotência, heartbeat, fencing de
proprietário obsoleto, concorrência de claims, retomada de checkpoint após falha,
rotas `advance`, `review` e `end`, seleção com empate ou bloqueio, outbox e
redelivery após falha de publicação, redelivery de
mensagem inválida até a DLQ e mensagem válida pelo caminho público SQS → event
source mapping → Lambda implantada → PostgreSQL → SQS de saída.

A suíte também testa modelos Pydantic, validação do processo, catálogo, recursos
autorais, isolamento dos agentes, minimax, matriz completa de interações,
contextos e rotas do workflow, falhas estruturais, round-trip de skill, tracing,
redaction, sessões independentes e invariantes transacionais do PostgreSQL.

PDB, parsing de CLI, `show`/`export` em filesystem e SQLite não fazem parte deste
projeto Lambda.

## Persistência e retomada

- `sessions` e `artifacts` são registros de negócio;
- `session_output_outbox` guarda o evento terminal antes da publicação;
- `execution_requests` controla idempotência, proprietário, lease e tentativas;
- o heartbeat renova o lease durante a execução e cada escrita de negócio exige
  proprietário ativo e lease não expirado;
- as tabelas do `PostgresSaver` armazenam snapshots técnicos do LangGraph;
- `schema_migrations` registra nome e SHA-256 de cada migração aplicada; uma
  migração já aplicada que tenha sido alterada é rejeitada;
- falha de uma tentativa expira o lease para redelivery;
- uma sessão marcada como `failed` é restaurada para `created` ou `running`
  somente quando há checkpoint pendente que permita retomada;
- pedido já `completed` é reconhecido sem nova execução;
- mesmo `request_id` com payload diferente falha imediatamente.

## Fila de saída

Cada sessão encerrada com sucesso operacional produz um único evento lógico
`session.completed`, versão 1. O evento inclui `event_id`, os identificadores da
requisição, sessão, thread e squad, o estado terminal, o estado da seleção, o
resultado textual e os IDs dos artefatos persistidos. Os artefatos completos
continuam canônicos no PostgreSQL.

O evento é gravado em `session_output_outbox` antes do `SendMessage`. A entrega só
é marcada como publicada após resposta bem-sucedida do SQS. Uma falha expira o
lease da requisição; a redelivery reutiliza o mesmo `event_id` e o mesmo payload,
sem executar novamente um grafo já terminal. Como SQS padrão é *at-least-once*, o
consumidor deve deduplicar por `event_id`.

## Limites

- timeout da função local: 900 segundos;
- visibility timeout da fila: 900 segundos;
- lote SQS: 1;
- tentativas antes da DLQ: 3;
- ZIP de implantação direta: 52.428.800 bytes (50 MiB);
- conteúdo descompactado do pacote e layers: 262.144.000 bytes (250 MiB);
- limite máximo de passos: `CREW_MAX_STEP_LIMIT`;
- duração do lease: `CREW_REQUEST_LEASE_SECONDS`.

## Artefatos e projeções

Os artefatos canônicos são persistidos em PostgreSQL e o resultado da sessão é
encaminhado para a fila SQS de saída. O runtime Lambda não grava `outputs/`,
Markdown ou JSON em filesystem local, pois o armazenamento da função é efêmero.
`src/services/outputs.py` permanece disponível apenas como código de projeção;
ele não integra o fluxo Lambda.

A raiz de `config/` é derivada da localização do handler dentro do ZIP, sem
depender do diretório de extração usado pelo AWS Lambda ou pelo MiniStack.

O projeto local usa PostgreSQL diretamente. Uma arquitetura AWS futura com API
REST de persistência e outro checkpointer é uma migração separada e não altera
automaticamente este código.
