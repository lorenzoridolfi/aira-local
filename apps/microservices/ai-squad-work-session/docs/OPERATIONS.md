# Operação local, build e verificação

## Ambiente autoritativo

O build e a validação do pacote Lambda são executados em Linux x86_64. O host
atual é `lorenzo@192.168.1.2`; o projeto pode estar em qualquer diretório e todos
os comandos abaixo partem da raiz do projeto exportado.

O macOS pode ser usado para editar os arquivos, mas não valida wheels nativos nem
substitui a execução do ZIP no Linux.

## Preparação

```bash
uv run python scripts/linux.py sync --config linux-development.json
uv run python scripts/linux.py bootstrap --config linux-development.json
```

O Compose inicia MiniStack com SQS, Lambda e RDS. O RDS cria um PostgreSQL real
em container. O socket Docker precisa estar acessível ao usuário que executa o
MiniStack.

`linux-development.json` declara host SSH, diretório remoto, executável `uv`,
PATH remoto explícito, versão Python, configurações de build/provisionamento e exclusões do `rsync`.
Nenhuma operação usa `rsync --delete`; `.env`, virtualenvs, caches e artefatos
gerados não são transferidos. `bootstrap` cria `.env` a partir do exemplo somente
quando o arquivo ainda não existe.

O host Linux mantém o vault criptografado em
`/home/lorenzo/crew-lambda/.env.enc.azure` e a chave em
`/home/lorenzo/keys/openai.key`. O Compose monta os arquivos somente para leitura
em `/run/crew-vault`; nenhum deles entra no contexto do build Docker ou no ZIP.

## Configuração do build

`lambda-build.json` é o contrato integral do build:

| Campo | Função |
|---|---|
| `python_version` | Versão de Python usada para selecionar wheels |
| `python_platform` | Plataforma Linux do pacote |
| `source_directory` | Código copiado para a raiz do ZIP |
| `application_config_directory` | Catálogo Crew copiado para `config/` |
| `build_directory` | Diretório de staging transitório |
| `output_zip` | Pacote publicável |
| `output_manifest` | Manifesto de integridade e tamanho |
| `compressed_limit_bytes` | Limite do ZIP enviado diretamente ao Lambda |
| `uncompressed_limit_bytes` | Limite total do conteúdo descompactado e layers |

Os limites oficiais configurados são:

| Medida | Bytes | MiB |
|---|---:|---:|
| ZIP compactado para upload direto | 52.428.800 | 50 |
| Conteúdo descompactado, incluindo layers | 262.144.000 | 250 |

O parser rejeita valores vazios, chaves desconhecidas, inteiros não positivos e
limites superiores às cotas oficiais. O empacotador mede o arquivo ZIP final e
soma `ZipInfo.file_size` de todas as entradas. Um pacote acima de qualquer limite
falha antes de substituir o último artefato válido.

## Geração do ZIP

```bash
uv run python scripts/linux.py build --config linux-development.json
```

O processo:

1. exporta somente dependências de runtime travadas em `uv.lock`;
2. instala wheels binários para a plataforma configurada;
3. combina dependências, `src/` e `config/` sem colisões ou links simbólicos;
4. exige `services.lambda_handler.handler`;
5. normaliza ordem, timestamps e permissões;
6. valida integridade e ambos os limites;
7. grava ZIP e manifesto no mesmo filesystem por substituição atômica.

O manifesto registra SHA-256, quantidade de arquivos, tamanhos medidos, limites,
runtime e handler. O provisionamento rejeita divergência entre ZIP, manifesto e
`lambda-build.json`.

## Provisionamento MiniStack

```bash
uv run python scripts/linux.py provision --config linux-development.json
```

`ministack.json` informa classe e armazenamento do RDS, visibility timeout,
redrive, role, timeout e memória da função, tamanho do lote, readiness timeout e
endpoint MiniStack visto pelos workers Lambda.
O provisionador cria ou atualiza:

1. instância PostgreSQL no RDS local;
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

Testes determinísticos sem MiniStack:

```bash
uv run python -m pytest -q -m "not integration"
```

Os oito testes que consomem Azure OpenAI real usam o marcador `real_llm` e ficam
ignorados por padrão. O opt-in exige os dois argumentos abaixo; qualquer forma
parcial não executa chamadas reais:

```bash
uv run python scripts/linux.py real-llm --config linux-development.json
```

O serviço `test-runner` executa os testes dentro do Compose com os mesmos mounts
somente-leitura usados pelo MiniStack. Cada teste coletado é executado uma vez por
comando. Os testes opt-in executam somente mediante autorização explícita. A cobertura inclui
contratos estruturados, progressive disclosure, workflow Lambda completo com
PostgreSQL e SQS de saída, dossier, matriz de avaliação, informação insuficiente,
revisão e referências de facilitação.

Validação completa após provisionamento:

```bash
uv run python scripts/linux.py test --config linux-development.json
```

O ciclo completo sincroniza, prepara, constrói, provisiona e valida:

```bash
uv run python scripts/linux.py all --config linux-development.json
```

A suíte integrada usa modelos determinísticos injetados e não chama Azure. Ela
verifica:

- recursos SQS, Lambda, RDS e event source mapping reais no MiniStack;
- schema de negócio, leases e checkpoints PostgreSQL;
- concorrência de claims, lease ativo, heartbeat, fencing de proprietário
  obsoleto, liberação após falha, recuperação e conclusão;
- workflow completo com Deep Agents, LangGraph e persistência;
- rotas `advance`, `review` e `end`, seleção com empate e seleção bloqueada;
- reconhecimento idempotente da mesma entrega concluída;
- retomada de uma avaliação interrompida pelo checkpoint persistido;
- redelivery pelo event source mapping e chegada à DLQ após três falhas;
- mensagem válida pelo SQS, event source mapping, Lambda implantada com o ZIP
  real, persistência terminal no PostgreSQL e evento na fila SQS de saída;
- outbox persistida antes da publicação e retomada do mesmo evento após falha do
  primeiro envio, sem nova execução do grafo terminal.

A suíte testa contratos de domínio, validação de processo, catálogo, dossiers,
memória e skills, isolamento de agentes, minimax, matriz de interações, contextos
e rotas do workflow, falhas estruturais, round-trip de skill, correlação de
falhas, tracing, redaction, isolamento entre sessões, PostgreSQL, SQS e outbox.

PDB, comandos da CLI, projeções em filesystem e SQLite não pertencem ao projeto
Lambda.

O teste de DLQ reduz temporariamente o visibility timeout da fila para um segundo
e o restaura para 900 segundos em bloco `finally`.

## Envio de sessão

```bash
uv run python scripts/send_session.py \
  --squad-id technical-incident-triage \
  --challenge "Descrição do desafio" \
  --step-limit 25
```

O comando carrega `.env`, valida os campos e envia uma mensagem com
`request_id`, `session_id` e `thread_id` independentes. Uma execução real exige
o vault e a chave montados nos caminhos declarados por `ministack.json`.

## Evidência de pacote isolado

Além da importação durante a execução MiniStack, o ZIP deve ser extraído e
importado com Python 3.13 em modo isolado, adicionando apenas o diretório extraído
ao `sys.path`. A verificação precisa importar o handler e as extensões nativas
`cryptography`, `psycopg` e `tiktoken` a partir do pacote extraído, não da
virtualenv do projeto.

## Contrato da fila de saída

O destino é `CREW_OUTPUT_QUEUE_URL`, criado localmente com o nome
`CREW_OUTPUT_QUEUE_NAME`. A versão inicial publica um evento por sessão:

```json
{
  "schema_version": 1,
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

O handler deriva a raiz da aplicação da própria localização dentro do ZIP. Isso
mantém `config/` acessível tanto em `/var/task` na AWS quanto no diretório de
extração escolhido pelo MiniStack.

O runtime persiste registros canônicos e a outbox em PostgreSQL, envia o evento
terminal para SQS e registra tracing estruturado no log. Não grava `outputs/`,
Markdown ou JSON no filesystem efêmero da função. `src/services/outputs.py` não
participa do fluxo Lambda.
