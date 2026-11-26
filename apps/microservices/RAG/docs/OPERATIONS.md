# Operação, deployment e verificação

## Ambiente autoritativo

O build e a validação da imagem Lambda são executados em Linux x86_64. O host
atual é `lorenzo@192.168.1.20`; `192.168.1.2` é o servidor de teste antigo,
sem GPU. O projeto pode estar em qualquer diretório e todos
os comandos abaixo partem da cópia autoritativa no Mac.

O macOS pode ser usado para editar os arquivos, mas não valida wheels nativos nem
substitui a execução da imagem no Linux.

## Comandos permitidos

```bash
src/lambda/scripts/sync
src/lambda/scripts/run
src/lambda/scripts/test-all
src/lambda/scripts/test-list tests/test_arquivo.py::test_nome
src/lambda/scripts/test-one tests/test_arquivo.py::test_nome
```

Os scripts devem pertencer a `root`, ter modo `0555` e não ser graváveis.
`sync`, `run` e `test-all` não aceitam argumentos; `test-list` e `test-one`
aceitam apenas node IDs validados. `run` chama `sync`; os runners de teste usam a
réplica existente e não sincronizam. Nenhuma execução remota depende de SSH
digitado separadamente.

`sync` usa `rsync --delete` do Mac para `/home/lorenzo/crew` e faz uma segunda
passagem seca com checksum. Se houver qualquer diferença restante, o comando
falha. Segredos, dados persistentes, ambientes, caches e artefatos gerados são
excluídos da réplica.

`run` sincroniza, inicia os serviços, constrói a imagem de produção, valida a
cota, migra o banco e atualiza filas, função e mapping. Os runners de teste
preparam o runtime com integrações e executam pytest pelo ambiente `uv` congelado
do Linux. A suíte padrão pula testes com LLM real; somente
`test-list --real-llm` os habilita para node IDs explícitos.

O Compose inicia MiniStack com SQS e Lambda e um único PostgreSQL 17 com pgvector
na porta 5432. Não há RDS nem segundo banco. O socket Docker precisa estar
acessível ao usuário que executa o MiniStack.

Virtualenvs, caches, artefatos gerados e segredos ficam fora da sincronização.
Os serviços são compostos pelo Hydra e não criam nem carregam `.env`.

O host Linux usa o vault criptografado em
`/home/lorenzo/crew/.env.enc.azure` e a chave em
`/home/lorenzo/keys/openai.key`. Os caminhos são fornecidos
explicitamente por `credentials.vault_path` e `credentials.key_path` no Hydra;
a ausência de qualquer caminho impede sua composição.
O Compose monta os arquivos somente para leitura
em `/run/crew-vault`; nenhum deles entra no contexto do build Docker.

## Build e configuração da imagem

O build usa a seção Hydra `image` e `Dockerfile.lambda`. O alvo `production`
instala todas as dependências de runtime de `uv.lock` na
base AWS Lambda Python 3.13. O alvo `integration` acrescenta o handler de testes
e o fake com fila. O build inspeciona cada imagem diretamente, valida a cota de
10 GiB e usa o ID imutável da imagem de produção construída na mesma execução.
Não há manifesto intermediário.

Configure `aws.deployment_directory` no Hydra. O provisionador
grava ali `crew_deployment.yaml`, com permissões 0600 em diretório 0700, compondo
os nós Hydra nativos e os endereços dos recursos provisionados.
Esse diretório fica fora do build e da sincronização. Os workers montam a
configuração em `/run/crew-config` e o vault em `/run/crew-vault`, somente para
leitura. A rede Docker permite acesso ao MiniStack pelo nome do container e ao
PostgreSQL por `host.docker.internal`.

## Provisionamento MiniStack

A seção Hydra `provision` informa endereços do PostgreSQL, visibility timeout,
redrive, role, timeout e memória da função, tamanho do lote, readiness timeout e
endpoint MiniStack visto pelos workers Lambda.
O provisionador cria ou atualiza:

1. usa o PostgreSQL com pgvector iniciado pelo Compose;
2. schema de negócio, leases e tabelas do `PostgresSaver`;
3. DLQ, fila SQS de entrada com redrive e fila SQS de saída por sessão;
4. função Lambda de 900 segundos e 2.048 MiB;
5. event source mapping com lote 1 e `ReportBatchItemFailures`.

As migrações são imutáveis: `schema_migrations` registra nome e SHA-256, cada
arquivo é aplicado uma vez e qualquer alteração posterior é rejeitada. Antes de
atualizar o código, um mapping existente é desabilitado; o provisionador aguarda
a função ficar pronta antes de reabilitá-lo.

O provisionamento é idempotente e não executa Azure OpenAI. As credenciais Azure
só são necessárias quando uma mensagem válida chega à função implantada e exige
respostas reais dos participantes.

## Testes

```bash
src/lambda/scripts/test-all
```

O comando executa cada teste coletado uma vez. A suíte integrada usa modelos
determinísticos; os testes marcados `real_llm` são pulados. Para um lote real,
use `src/lambda/scripts/test-list --real-llm` com node IDs explícitos. A suíte
verifica:

- recursos SQS, Lambda, PostgreSQL e event source mapping reais no MiniStack;
- schema de negócio, leases e checkpoints PostgreSQL;
- concorrência de claims, lease ativo, heartbeat, fencing de proprietário
  obsoleto, liberação após falha, recuperação e conclusão;
- workflow completo com agentes LangChain/LangGraph e persistência;
- rotas `advance`, `review` e `end`, seleção com empate e seleção bloqueada;
- reconhecimento idempotente da mesma entrega concluída;
- retomada de uma avaliação interrompida pelo checkpoint persistido;
- redelivery pelo event source mapping e chegada à DLQ após três falhas;
- mensagem válida pelo SQS, event source mapping, Lambda implantada com a imagem
  real, persistência terminal no PostgreSQL e evento na fila SQS de saída;
- outbox persistida antes da publicação e retomada do mesmo evento após falha do
  primeiro envio, sem nova execução do grafo terminal.

A suíte testa contratos de domínio, validação de processo, catálogo sem dossiê ou memória Markdown injetados,
memória de trabalho e skills, isolamento de agentes, minimax, matriz de interações, contextos
e rotas do workflow, falhas estruturais, round-trip de skill, correlação de
falhas, tracing, redaction, isolamento entre sessões, PostgreSQL, SQS e outbox.

PDB, comandos da CLI, projeções em filesystem e SQLite não pertencem ao projeto
Lambda.

O teste de DLQ reduz temporariamente o visibility timeout da fila para um segundo
e o restaura para 900 segundos em bloco `finally`.

## Evidência de imagem isolada

O teste integrado invoca o handler de produção pelo MiniStack, exigindo
composição Hydra, abertura do PostgreSQL e resposta parcial para um corpo
inválido. Outro teste usa a imagem de integração construída no mesmo lote para
percorrer SQS, mapping, Lambda, PostgreSQL e a fila de saída.

## Contrato da fila de saída

O destino vem de `runtime.output_queue_url` e a fila é criada com
`aws.output_queue_name`. A aplicação publica um evento por sessão:

```json
{
  "event_id": "sha256 estável",
  "event_type": "session.completed",
  "request_id": "...",
  "session_id": "...",
  "thread_id": "...",
  "squad_id": "...",
  "session_status": "completed",
  "selection_status": "selected",
  "result": "...",
  "artifact_ids": ["..."],
  "completed_at": "..."
}
```

`event_id` identifica o evento lógico e não a tentativa de entrega. A tabela
`session_output_outbox` mantém o payload imutável e `published_at`. Falha no SQS
mantém a outbox pendente e libera a requisição para redelivery. SQS padrão pode
repetir uma mensagem quando há falha após o envio e antes da marcação; todo
consumidor deve deduplicar pelo `event_id`.

## Arquivos de configuração e projeções

O handler deriva a raiz da aplicação de `/var/task` na imagem e compõe a
configuração privada montada em `/run/crew-config`.

O runtime persiste registros canônicos e a outbox em PostgreSQL, envia o evento
terminal para SQS e registra tracing estruturado no log. Não grava `outputs/`,
Markdown ou JSON no filesystem efêmero da função. `src/services/outputs.py` não
participa do fluxo Lambda.
