# Crew Lambda

Projeto autônomo que recebe sessões Crew por SQS e as executa em Lambda. No
ambiente local, MiniStack fornece SQS e Lambda; um PostgreSQL com pgvector armazena os
registros de negócio, os leases idempotentes e os checkpoints do LangGraph.

O código da aplicação Lambda é a fonte compartilhada. Os links da CLI apontam
para essa implementação; o Linux recebe a réplica da árvore definida no Mac.

Os participantes são criados por `langchain.agents.create_agent`, que compila
agentes LangGraph. `CrewSkillsMiddleware` apresenta nome, descrição e caminho
das skills autorizadas antes da preparação de contexto pelo LangMem. O corpo de
`SKILL.md` é lido sob demanda por `read_file`, exclusivamente do conteúdo congelado
no catálogo. A ferramenta não acessa o disco nem permite escrita ou execução.
`skills.read_default_lines`, em `crew_catalog.yaml`, configura a página padrão;
`offset` e `limit` selecionam outras páginas. Não há dependência de Deep Agents.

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
- acesso ao socket Docker para os workers Lambda.

## Preparação

Todas as configurações da aplicação são compostas pelo Hydra a partir de
`config/hydra/*.yaml`, com os schemas Python existentes. A operação usa os
scripts protegidos abaixo. `sync`, `run` e `test-all` não aceitam argumentos; os
runners focados recebem somente node IDs de `tests/`:

```bash
src/lambda/scripts/sync
src/lambda/scripts/run
src/lambda/scripts/test-all
src/lambda/scripts/test-list tests/test_arquivo.py::test_nome
src/lambda/scripts/test-one tests/test_arquivo.py::test_nome
```

`sync` replica Mac para `/home/lorenzo/crew` com `rsync --delete` e confere a
réplica por checksum. Ambientes, caches, artefatos, documentação e segredos são
excluídos. `run` chama `sync`, inicia PostgreSQL/MiniStack, constrói a imagem de
produção, valida seu tamanho, aplica migrações e provisiona filas, função e
mapping. Os runners de teste não sincronizam: eles preparam o runtime da réplica
existente e executam pytest no Linux. `test-all` mantém casos `real_llm` pulados;
somente `test-list --real-llm` os habilita explicitamente.

O ambiente Linux atual é `192.168.1.20`; `192.168.1.2` é o servidor antigo.
Os caminhos do vault e da chave existentes são configurados explicitamente por
`credentials.vault_path` e `credentials.key_path` no Hydra. O Compose monta ambos somente para leitura em
`/run/crew-vault`. A imagem não contém o vault, a chave nem valores de credenciais.

O build usa `Dockerfile.lambda` e a seção `image` de
`crew_operations.yaml`, preservando as dependências de runtime do lockfile. A
imagem recém-construída é inspecionada diretamente pelo Docker e seu ID imutável
é enviado ao MiniStack na mesma execução. Não existe manifesto intermediário.
O limite validado é 10 GiB. O alvo de integração acrescenta o handler de testes
e o LLM fake com fila.

O provisionador gera `crew_deployment.yaml` no diretório privado indicado por
`aws.deployment_directory`. O Compose monta esse diretório em
`/run/crew-config`, somente para leitura. O handler compõe essa configuração
Hydra explicitamente; a ausência do arquivo interrompe a execução.
O diretório de implantação fica fora da sincronização e do contexto Docker.

A seção `provision` declara os recursos operacionais locais: endereço e porta
do PostgreSQL, visibility timeout e redrive da fila, role, timeout e memória da função,
tamanho do lote, timeout de readiness e endpoint MiniStack visto pelos workers.

O provisionador é idempotente e executa, nesta ordem:

1. constrói a imagem a partir da réplica atual e valida o tamanho real;
2. usa o PostgreSQL único iniciado pelo Compose e habilita a extensão vector;
3. aplica cada `migrations/*.sql` uma vez e configura o `PostgresSaver`;
4. cria DLQ, fila SQS de entrada e fila SQS de saída conforme a seção Hydra `aws`;
5. cria ou atualiza a função Lambda;
6. cria ou atualiza o event source mapping com lote 1 e resposta parcial.

O Compose recebe seu conteúdo do nó Hydra `crew_compose`, por stdin. O provisionador,
o envio SQS, o build e a aplicação não carregam `.env` nem `.env.example`.
`crew_catalog.yaml` contém participantes, métodos e squads; skills continuam sendo
recursos Markdown. Identidades de tenant, usuário e contexto são campos do request.

## Verificação

Depois de conferir a réplica por uma execução separada de `sync`, a suíte padrão
é executada por:

```bash
src/lambda/scripts/test-all
```

Casos focados usam `test-one` ou `test-list`. Casos com LLM real permanecem
pulados na suíte padrão e só são executados por `test-list --real-llm` com node
IDs explícitos.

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
- imagem de implantação: 10.737.418.240 bytes (10 GiB);
- limite máximo de passos: `runtime.maximum_step_limit`;
- duração do lease: `runtime.request_lease_seconds`.

## Artefatos e projeções

Os artefatos canônicos são persistidos em PostgreSQL e o resultado da sessão é
encaminhado para a fila SQS de saída. O runtime Lambda não grava `outputs/`,
Markdown ou JSON em filesystem local, pois o armazenamento da função é efêmero.
`src/services/outputs.py` permanece disponível apenas como código de projeção;
ele não integra o fluxo Lambda.

A raiz de `config/` é derivada da localização do handler dentro da imagem, sem
depender do diretório de trabalho do processo.

O projeto local usa PostgreSQL diretamente. Uma arquitetura AWS futura com API
REST de persistência e outro checkpointer é uma migração separada e não altera
automaticamente este código.
