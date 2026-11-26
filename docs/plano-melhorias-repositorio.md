# Plano de melhorias do repositorio

## Objetivo

Melhorar a seguranca, a previsibilidade das entregas e a manutencao do monorepo,
priorizando mudancas com alto impacto e baixo ou medio esforco. O plano evita
refatoracoes amplas antes de corrigir os riscos operacionais mais importantes.

## Principios

- Corrigir primeiro riscos de seguranca e isolamento de dados.
- Tornar os checks existentes confiaveis antes de adicionar novas ferramentas.
- Preferir mudancas pequenas, testaveis e entregues separadamente.
- Nao usar quantidade de testes como substituto para determinismo e cobertura de
  comportamento relevante.
- Manter deploy, verificacao de qualidade e testes de integracao como etapas
  independentes.

## Prioridades

| Prioridade | Intervencao                                                | Impacto | Esforco estimado |
| ---------- | ---------------------------------------------------------- | ------- | ---------------- |
| P0         | Remover o fallback de tenant fora do ambiente local        | Critico | Baixo            |
| P0         | Padronizar e validar as policies RLS                       | Critico | Medio            |
| P1         | Criar um gate obrigatorio para pull requests               | Alto    | Medio            |
| P1         | Tornar os testes de integracao reproduziveis               | Alto    | Medio            |
| P1         | Fazer os comandos raiz cobrirem todos os servicos ativos   | Alto    | Baixo            |
| P2         | Endurecer buildspecs, lockfiles e ferramentas de qualidade | Alto    | Medio            |
| P2         | Separar permissoes IAM por servico                         | Alto    | Medio            |
| P3         | Evoluir observabilidade, contratos e modulos muito grandes | Alto    | Alto             |

## 1. Isolamento de tenant

### Situacao

O gateway usa um UUID padrao quando o token autenticado nao possui `tenant_id`.
Esse comportamento facilita o desenvolvimento local, mas pode associar uma
requisicao ao tenant errado em outros ambientes.

### Acoes

- Permitir o fallback somente quando uma configuracao explicita de desenvolvimento
  estiver habilitada.
- Rejeitar tokens sem `tenant_id` em staging e producao.
- Validar o formato UUID antes de propagar `x-tenant-id`.
- Cobrir tokens sem tenant, tenant invalido e tenant valido em testes do gateway.
- Documentar quais emissores e fluxos devem incluir o claim.

### Criterio de aceite

Uma requisicao autenticada sem tenant recebe erro antes de chegar ao servico de
destino em qualquer ambiente diferente do local.

## 2. Row Level Security

### Situacao

As migrations usam tanto `app.tenant_id` quanto `app.current_tenant_id`, enquanto
o `PrismaService` configura `app.tenant_id`. Essa divergencia pode fazer uma policy
falhar ou nao proteger uma tabela como esperado.

### Acoes

- Inventariar todas as tabelas tenant-scoped e suas policies.
- Escolher um unico nome para a variavel de sessao.
- Criar uma migration corretiva aditiva para as policies divergentes.
- Executar os testes com um usuario PostgreSQL que nao seja owner das tabelas.
- Verificar se `FORCE ROW LEVEL SECURITY` e necessario para o modelo de conexao da
  aplicacao.
- Adicionar testes com dois tenants para leitura, insercao, alteracao e exclusao.

### Criterio de aceite

O tenant A nao consegue consultar nem alterar registros do tenant B, mesmo quando
uma query omite acidentalmente o filtro por tenant.

## 3. Gate obrigatorio de pull request

### Situacao

O repositorio possui comandos de build, lint, typecheck e testes, mas eles nao
formam um gate unico e confiavel. Alguns pipelines de deploy tratam falhas de teste
apenas como aviso.

### Acoes

Criar um pipeline de validacao com:

```text
instalacao com lockfile congelado
format:check
lint
typecheck
testes unitarios
build
testes de integracao relevantes
```

- Tornar todas as etapas obrigatorias para merge.
- Executar inicialmente apenas os pacotes afetados para reduzir o tempo do PR.
- Manter testes E2E mais longos em uma etapa separada.
- Separar o quality gate do processo de publicacao e deploy.
- Impedir que uma falha seja convertida em sucesso apenas por mensagem de warning.

### Criterio de aceite

Uma alteracao nao pode ser integrada quando qualquer check obrigatorio falha.

## 4. Linha de base de lint e typecheck

### Situacao

Os comandos globais apresentam erros preexistentes. Isso reduz a utilidade dos
checks porque novas falhas podem ficar escondidas no ruido conhecido.

### Acoes

- Registrar a quantidade atual de erros por pacote.
- Corrigir os erros em lotes pequenos, sem refatoracoes adjacentes.
- Priorizar codigo de producao antes de testes e codigo legado.
- Elevar gradualmente regras criticas do ESLint de warning para erro.
- Nao aceitar novos erros enquanto o estoque antigo e reduzido.

### Criterio de aceite

`pnpm lint` e `pnpm typecheck` passam na raiz sem listas permanentes de excecao.

## 5. Testes de integracao reproduziveis

### Situacao

Parte da suite depende de dados previamente criados ou de um banco em estado
especifico. Reexecucoes podem alterar contagens e produzir falhas sem relacao com
o codigo testado.

### Acoes

- Criar um banco descartavel por execucao ou schema isolado por worker.
- Tornar seed e limpeza idempotentes.
- Fazer cada teste criar somente os registros que utiliza.
- Evitar assertions baseadas em contagens globais do banco.
- Separar unitarios, integracao e E2E em comandos inequívocos.
- Executar a suite duas vezes consecutivas no pipeline de estabilizacao.

### Criterio de aceite

Duas execucoes consecutivas, sem intervencao manual, produzem o mesmo resultado.

## 6. Cobertura real do monorepo

### Situacao

O Turbo executa apenas scripts existentes em cada pacote. Pacotes sem `test`,
`lint` ou `typecheck` podem ser ignorados silenciosamente. Os microservicos Python
tambem nao participam integralmente dos comandos raiz.

### Acoes

- Criar uma matriz dos servicos ativos e checks exigidos por cada um.
- Adicionar scripts minimos ao app de documentacao e pacotes de UI/tokens.
- Criar um comando agregador para os microservicos Python.
- Fazer o pipeline falhar quando um servico ativo nao tiver os checks esperados.
- Excluir codigo legado de forma explicita, em vez de depender de omissao casual.

### Criterio de aceite

Todo servico ativo aparece no relatorio dos comandos raiz ou possui uma exclusao
documentada com justificativa.

## 7. Padronizacao das ferramentas

### TypeScript

- Confirmar que as configuracoes Jest antigas do `api-app` nao possuem consumidores
  e remove-las junto das dependencias obsoletas.
- Adicionar um script para executar `knip` onde ele ja esta configurado.
- Alinhar versoes principais de Node e TypeScript entre README, CI e pacotes.

### Python

- Adotar Ruff para lint e formatacao.
- Adotar Pyright ou mypy para verificacao de tipos.
- Usar Python 3.13 de forma consistente na documentacao e nos pipelines.
- Integrar os checks Python ao mesmo gate de PR.

### Criterio de aceite

Cada linguagem possui comandos locais e de CI equivalentes, documentados e
reproduziveis.

## 8. Buildspecs e dependencias

### Situacao

Os buildspecs repetem etapas de instalacao, analise, publicacao e deploy. Alguns
usam instalacao sem lockfile congelado ou imprimem variaveis do ambiente.

### Acoes

- Usar `--frozen-lockfile` em todos os builds.
- Remover `printenv` e instalacoes de ferramentas nao utilizadas.
- Evitar atualizacoes de sistema nao deterministicas durante o build.
- Extrair passos repetidos para scripts versionados no repositorio.
- Manter nos buildspecs apenas a composicao especifica de cada servico.
- Fixar imagens e ferramentas relevantes por versao.

### Criterio de aceite

O mesmo commit produz builds equivalentes, sem depender da versao mais recente de
uma ferramenta baixada durante o pipeline.

## 9. Permissoes AWS

### Situacao

Servicos ECS compartilham uma task role ampla. Isso aumenta o impacto de uma
credencial comprometida e dificulta identificar quais permissoes sao realmente
necessarias.

### Acoes

- Criar uma task role por servico.
- Conceder acesso somente aos buckets, filas e secrets usados pelo servico.
- Remover do frontend qualquer acesso a banco, secrets ou filas de backend.
- Validar as roles com testes do CDK e `cdk-nag`.
- Revisar permissoes novamente depois de observar acessos reais em staging.

### Criterio de aceite

Cada servico possui uma role propria e nao acessa recursos fora de sua
responsabilidade.

## 10. Observabilidade

### Acoes

- Padronizar logs JSON nos servicos Python.
- Remover `print()` de caminhos de aplicacao.
- Propagar o correlation ID em HTTP, SSE, WebSocket e filas.
- Criar alarmes para ALB, ECS, Lambda, SQS/DLQ, Redis e PostgreSQL.
- Confirmar que o topico de alertas possui assinantes ativos.
- Definir poucos SLOs iniciais: disponibilidade, taxa de erro e latencia.
- Avaliar OpenTelemetry somente depois da padronizacao basica de logs e metricas.

### Criterio de aceite

Uma falha de servico pode ser detectada e correlacionada sem depender de busca
manual em varios logs desconectados.

## 11. Divida arquitetural

### Acoes

- Decompor gradualmente modulos muito grandes, comecando por responsabilidades que
  ja possuem testes claros.
- Catalogar endpoints `501`, Lambdas incompletas e codigo legado.
- Remover codigo sem uso ou colocar funcionalidades incompletas atras de feature
  flags.
- Criar testes de contrato para headers, schemas, SSE e WebSocket entre servicos.
- Registrar decisoes de tenancy, autenticacao, CI e fronteiras de servico em ADRs
  curtos.

### Criterio de aceite

Componentes incompletos deixam de parecer funcionais, e mudancas de contrato entre
servicos passam a ser detectadas antes do deploy.

## Sequencia sugerida

As estimativas abaixo consideram um responsavel usando OpenCode para exploracao,
edicao, execucao de testes e revisao de diffs. Pressupoem acesso aos ambientes e
ausencia de bloqueios externos. Tempo de pipeline, revisao humana de seguranca e
aprovacoes de infraestrutura continua necessario.

### Ciclo 1: seguranca basica (1 a 2 dias)

1. Fechar o fallback de tenant fora do ambiente local.
2. Inventariar e testar RLS.
3. Preparar a migration corretiva das policies divergentes.
4. Validar isolamento com dois tenants e usuario PostgreSQL nao-owner.

### Ciclo 2: gate e testes reproduziveis (1 a 3 dias)

1. Criar o gate minimo de PR.
2. Corrigir o comando de integracao para usar banco descartavel.
3. Executar a suite duas vezes para confirmar determinismo.
4. Atualizar README, versoes suportadas e lista de servicos.

### Ciclo 3: qualidade do monorepo (2 a 5 dias)

1. Zerar erros de lint e typecheck por pacote.
2. Incluir todos os servicos ativos nos comandos raiz.
3. Padronizar os checks Python.
4. Endurecer e reduzir duplicacao nos buildspecs.
5. Remover configuracoes e dependencias obsoletas confirmadas.

### Ciclo 4: infraestrutura e evolucao (3 a 8 dias, por entregas independentes)

1. Separar roles IAM.
2. Completar alarmes e logs estruturados.
3. Adicionar contratos entre servicos.
4. Decompor modulos grandes e retirar legado.
5. Introduzir tracing distribuido se os dados operacionais justificarem.

O prazo total esperado para os tres primeiros ciclos e de aproximadamente 4 a 10
dias de trabalho assistido. O quarto ciclo deve ser dividido em PRs independentes,
pois depende mais de validacao operacional do que de velocidade de implementacao.

## Indicadores de progresso

- Percentual de PRs integrados com todos os checks verdes.
- Quantidade de erros de lint e typecheck na raiz.
- Taxa de testes instaveis ou dependentes de reexecucao.
- Percentual de servicos ativos cobertos pelos comandos raiz.
- Quantidade de policies RLS verificadas por teste de isolamento.
- Quantidade de servicos usando role IAM exclusiva.
- Tempo medio para identificar a origem de uma falha em staging.

## Governanca de codigo assistido por IA

O uso de IA nao precisa ser proibido, mas o resultado deve seguir os mesmos gates
de qualquer outra contribuicao:

- Diffs pequenos e com objetivo unico.
- Descricao do comportamento alterado e do risco operacional.
- Teste que demonstre a correcao ou proteja o comportamento existente.
- Revisao humana obrigatoria para autenticacao, tenancy, migrations e IaC.
- Nenhuma refatoracao ampla misturada a uma correcao funcional.
