# E-mail de resposta à infraestrutura — dimensionamento do ambiente de produção

**Gerado em:** 2026-07-31
**Origem:** [`respostas-infra.md`](./respostas-infra.md) — respostas detalhadas
**Base:** [`README.md`](./README.md) + [`estimativa.csv`](./estimativa.csv) — estimativa de 29/07

---

**ASSUNTO:**

```
[INFRA] Re: Dimensionamento do ambiente de produção — respostas + 3 pontos de atenção — Urgência: média
```

**Corpo:**

```
Bom dia,

Obrigado pelas perguntas — elas cobrem exatamente o que faltava fechar. Segue a resposta
de cada uma.

Antes de tudo, um contexto que ajuda a ler os números: em 29/07 fizemos um levantamento
de custo direto na conta viva (Cost Explorer + AWS CLI, somente leitura, nenhum recurso
alterado). Tudo o que está marcado abaixo como "medido" vem de lá ou do código-fonte da
plataforma. O que é projeção está marcado como "estimado", com o driver técnico explícito.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
DADOS DA SOLICITAÇÃO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Solicitante:  Diogo Miranda — Squad AIRA
Data:         31/07/2026
Assunto:      dimensionamento do ambiente de PRODUÇÃO (piloto)
Conta atual:  546494700342 (AIRA-DEV) · us-east-1
Referência:   homologação hoje custa ~$490/mês (medido, com imposto)

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
RESPOSTAS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1) Os 500 usuários são cadastrados, ativos por mês ou simultâneos?

   São USUÁRIOS ATIVOS POR DIA (DAU). Não é base cadastrada e não é simultâneo.
   A base cadastrada não dimensiona nada — usuário inativo é só uma linha de banco.

2) Quantos simultâneos, na média e no pico?

   Média na janela útil:      ~15 a 20 usuários simultâneos
   Pico:                      ~50 usuários simultâneos
   Execuções de IA no pico:   20 a 50 concorrentes

   Memória de cálculo: 500 sessões/dia ÷ 8h úteis, sessão média de ~15 min, com
   fator de pico 3x.

   Observação importante: o número que dimensiona esta plataforma NÃO é o de usuários
   simultâneos, é o de EXECUÇÕES CONCORRENTES DE IA. Um usuário navegando custa quase
   nada; um usuário rodando uma análise segura recurso por vários minutos.

3) Quais operações e quantas requisições por minuto?

   Operações: login/refresh, navegação na SPA, geração de personas, criação de
   questionário e entrevista com IA, triagem e execução de squad multiagente,
   exportação de PDF e indexação de documentos (RAG).

   Volume:
     - hoje, em homolog:  ~33 mil requisições/mês no WAF (medido)
     - produção piloto:   ~3 milhões de requisições/mês (estimado)
     - por usuário:       ~5 a 10 req/min em rajada de interação, ~0 no restante
     - LCU do ALB hoje:   $0,0165/mês (medido) — ou seja, tráfego HTTP é irrelevante

   ATENÇÃO — este é o ponto que mais muda o desenho:

   A carga desta plataforma não se mede em requisições por segundo. O trabalho pesado
   acontece dentro de UMA ÚNICA REQUISIÇÃO QUE FICA ABERTA POR MINUTOS (Server-Sent
   Events), enquanto o backend aguarda a resposta do modelo de linguagem.

   Isso tem duas consequências práticas para a infra, detalhadas no bloco "PEDIDOS"
   mais abaixo: os timeouts padrão derrubam sessão de usuário, e CPU média é um
   péssimo sinal de saturação para dois dos seis serviços.

4) Existem processamentos pesados (IA, relatórios, uploads, exportações)?

   Sim — é o núcleo do produto.

     - Inferência de LLM: roda no AZURE OPENAI, FORA DA AWS. Não aparece nesta fatura,
       mas gera egress pela NAT e mantém a task ocupada aguardando resposta.
       Timeout de chamada: 120s. Timeout de síntese: 300s.
     - Geração paralela de personas: rajada de CPU + várias chamadas de LLM em paralelo.
     - Execução de squad multiagente: até 4 threads por sessão.
     - Exportação de PDF: rajada de CPU e memória.
     - Embeddings (Bedrock/Cohere): $0,11/mês medido — irrelevante.

   Ressalva orçamentária: o custo de inferência de LLM NÃO está nos números deste
   e-mail, porque roda no Azure. Para um produto desta natureza ele tem grande chance
   de superar toda a infraestrutura AWS. Precisa ser tratado como linha de orçamento
   separada — não é omissão da estimativa, é escopo de outra fatura.

5) Volume inicial de dados, crescimento mensal e conexões simultâneas no banco?

   Volume:
                        hoje (medido)    produção 12 meses    crescimento
     RDS PostgreSQL     20 GB            100 GB               ~6 GB/mês
     S3 (7 buckets)     26 GB            100 GB               ~6 GB/mês
     ECR                ~6 GB            20 GB                cresce a cada build
     CloudWatch Logs    ~190 MB/mês      ~25 GB/mês           proporcional ao tráfego

   Conexões de banco (somadas a partir do pool configurado em cada serviço):

     api-squad      pool 5 + 10 overflow = 15 por task
     api-personas   pool 5 + 10 overflow = 15 por task
     api-app        ~5 por task (Prisma, padrão por vCPU)
     api-auth       ~5 por task (Prisma, padrão por vCPU)
     gateway/front  não acessam banco

     Total com 2 tasks por serviço:  ~80 conexões
     Total no pico (4 tasks):        ~160 conexões

   Cabe com folga: um db.t4g.medium suporta ~450 conexões pela fórmula padrão do RDS.
   NÃO é necessário RDS Proxy neste porte.

   Dois pedidos que valem $0 e evitam problema:
     - retenção de logs em 90 dias desde o início. Hoje 15 log groups estão com
       retenção "nunca expira" (medido). Enquanto o volume é novo isso é barato;
       sem política, cresce para sempre.
     - lifecycle policy no ECR, que hoje não existe.

6) Ambiente simples ou Multi-AZ desde o início?

   MULTI-AZ DESDE O INÍCIO. SLA alvo de 99,9%, DR por backup-restore com retenção
   de 30 dias, 2 AZs (não 3).

                        homolog hoje (medido)              produção
     Tasks Fargate      1 por serviço                      2 por serviço, em AZs distintas
     RDS                Single-AZ t3.small,                Multi-AZ t4g.medium gp3,
                        deletion protection OFF            deletion protection ON
     ElastiCache        1 nó, sem replication group        primary + réplica com failover
     NAT Gateway        1, em uma única AZ                 2 (um por AZ)
     GuardDuty          não habilitado                     habilitado

   Dois itens que costumam ser cortados e que invalidam o desenho:

     - O SEGUNDO NAT GATEWAY NÃO É OPCIONAL. Com um único NAT, a falha da AZ dele
       derruba o egress das DUAS AZs — e o Multi-AZ de todo o resto vira teatro.
       Cortá-lo economiza $33/mês e quebra o SLA de 99,9%.
     - A RÉPLICA DO ELASTICACHE É EXIGÊNCIA DO 99,9%. Hoje há um único nó sem
       replication group: perder o nó é perder todo o cache de uma vez, com
       stampede no RDS logo em seguida.

7) Pode ser desligado fora do horário comercial?

   Produção: NÃO. Ambiente com usuários e dados reais — nem RDS, nem cache, nem ALB.
   O que é aceitável, e já está previsto, é o autoscaling recuar ao piso de 2 tasks
   fora do pico.

   Homologação: SIM. O uso é de horário comercial em dias úteis e o desligamento
   noturno corta até 30% do bloco de Fargate. Se quiserem, tratamos isso em paralelo.

8) Capacidade mínima, máxima e métrica de escalonamento?

   Hoje é min 1 / max 2 (medido) — max 2 não dá margem alguma sobre um piso de 2.

     Serviço        CPU/RAM          Min  Max  Métrica
     gateway        1 vCPU / 2 GB     2    4   CPU 65% (target tracking)
     api-app        1 vCPU / 2 GB     2    4   CPU 65%
     api-auth       1 vCPU / 2 GB     2    4   CPU 65%
     front          1 vCPU / 2 GB     2    4   CPU 65%
     api-squad      2 vCPU / 4 GB     2    4*  métrica própria (ver abaixo)
     api-personas   2 vCPU / 4 GB     2    4   métrica própria (ver abaixo)

     * o max do api-squad pode precisar ir a 8 — depende do teste de carga, ver o
       ponto 2 do bloco seguinte.

   POR QUE CPU NÃO SERVE PARA api-squad E api-personas:

   Essas duas tasks passam a maior parte do tempo BLOQUEADAS aguardando o Azure
   OpenAI. Elas ficam 100% ocupadas com CPU baixa. Escalar por CPU nelas produz os
   dois erros ao mesmo tempo: não escala quando está saturada, e escala quando não
   precisa.

   A métrica correta é o número de execuções concorrentes ativas contra o teto por
   task. Divisão de responsabilidade:

     - Squad AIRA: publicamos a métrica customizada de sessões ativas no CloudWatch.
     - Infra: cria a política de target tracking sobre ela, com alvo em ~70% do teto.

   Enquanto essa métrica não existir, usem ALBRequestCountPerTarget como aproximação.
   É imperfeita (não enxerga a duração da conexão), mas é melhor sinal que CPU.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
TRÊS PEDIDOS CONCRETOS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Estes três itens saíram da leitura do código e do inventário da conta, e precisam
entrar no desenho ANTES do provisionamento — dois deles são difíceis de corrigir depois.

1) TIMEOUTS COMPATÍVEIS COM SSE

   A execução mais longa da plataforma tem timeout de 300s. Os padrões da AWS derrubam
   sessão de usuário no meio. Precisamos, no ambiente de produção:

     - idle timeout do ALB:                        >= 300s (padrão é 60s)
     - deregistration delay do target group:       >= 300s
     - cooldown de scale-in do autoscaling:        300s

   Sem isso, um deploy ou um evento de scale-in mata a análise que o usuário está
   rodando, e ele vê a tela cair.

2) STICKINESS NO TARGET GROUP DO api-squad

   Hoje o api-squad mantém o estado da sessão, o barramento de eventos e o controle
   de concorrência na memória do próprio processo. Com 2 ou mais tasks atrás do ALB,
   o navegador pode abrir o stream numa task diferente daquela que está executando a
   análise — e não recebe evento nenhum.

   Pedido: habilitar stickiness por cookie de aplicação no target group do api-squad.

   É uma mitigação, não a solução: não sobrevive à morte da task. A solução definitiva
   é externalizar esse estado para o Redis, e isso é trabalho nosso — já está mapeado
   e o ElastiCache necessário já está previsto na estimativa. Assumimos essa parte.

   Relacionado: há um chamado aberto de conexão SSE caindo por volta de 2 minutos.
   Esta é a hipótese principal.

3) VPC NOVA COM FAIXA MAIOR QUE /24

   A VPC atual (vpc-05944af3b3a064db7) é um /24 — 256 IPs no total. Cada task Fargate
   consome um IP de ENI. Com 12 tasks, 2 NATs, endpoints e ALBs em 2 AZs, o espaço
   aperta, e um evento de autoscaling pode falhar por exaustão de IP.

   Isso não é custo, é RISCO DE INDISPONIBILIDADE — e corrigir depois exige recriar
   a VPC. Recomendamos que produção nasça em VPC própria com /20 ou maior.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
CUSTO ESTIMADO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

     Cenário                                    Mensal      Anual
     Otimista (-20%)                            $845        $10.144
     BASE — Multi-AZ + Savings Plan 1 ano       $1.057      $12.680
     Pessimista (+20%)                          $1.268      $15.216

   Homolog hoje custa ~$490/mês (medido). Produção sai em 2,15x — não é multiplicador
   arbitrário: cada linha da planilha tem um driver técnico e um preço unitário
   derivado da própria fatura. Mais da metade do salto vem de três decisões: dobrar
   as tasks, Multi-AZ no RDS e o segundo NAT.

   Observações:
     - o imposto de 13,4% (gross-up Brasil) já está incluso, verificado em 2 faturas;
     - homolog continua existindo em paralelo, então a conta total fica em ~$1.547/mês;
     - o Savings Plan de 1 ano sem upfront economiza $177/mês (~$2.126/ano);
     - NÃO inclui o custo de LLM no Azure;
     - se o api-squad precisar ir a 8 tasks, somem ~$130/mês.

   Planilha linha a linha em anexo (estimativa.csv).

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
O QUE PRECISAMOS DE VOCÊS PARA FECHAR
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

   1. Produção será conta AWS separada?
      Impacto: ~$40/mês e muda a estratégia de Savings Plan, que é por conta.

   2. Produção precisa de conectividade com a rede corporativa MJV?
      Hoje pagamos $36,50/mês por um attachment de Transit Gateway cujo TGW pertence
      à conta 286776650372. Se não houver dependência, é corte imediato de ~$438/ano.
      É a economia mais fácil da lista.

   3. Qual o RPO/RTO formal esperado?
      Se o RTO exigido for menor que 1 hora, backup-restore não entrega e o desenho
      precisa virar pilot light (+~$150/mês).

   4. Podemos habilitar Container Insights em homologação agora?
      É o maior buraco da estimativa: sem métrica real de CPU/memória, o
      dimensionamento de "1 vCPU" é herança, não medição — e isso vale +/-40% no
      maior bloco de custo. Medir antes de comprometer 12 tasks em produção pode
      reduzir o compute pela metade.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
OTIMIZAÇÕES JÁ MAPEADAS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

   Não estão embutidas na estimativa base. Podemos tratar em conjunto:

     Migrar Fargate para ARM64/Graviton         $95-110/mês   rebuild das imagens
     Consolidar os 2 ALBs (o segundo atende
       apenas o target group do front)          $16,43/mês    baixo
     Reserved Instance no RDS (1 ano)           ~$27/mês      nenhum
     Reserved Node no ElastiCache (1 ano)       ~$14/mês      nenhum
     Fargate Spot apenas no front               até 70% no front

   Uma ressalva: Fargate Spot NÃO deve ser usado em api-squad nem em api-personas —
   uma interrupção derruba a execução em andamento do usuário.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
URGÊNCIA E PRAZO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Urgência:       média
Prazo desejado: fechar o desenho até 08/08/2026, para que o provisionamento não vire
                caminho crítico do go-live do piloto.
Observações:    não há incidente ativo. Dos três pedidos, o da VPC é o único
                irreversível depois de provisionado — se precisarem priorizar uma
                decisão, é essa.

Fico à disposição para uma call de 30 minutos se for mais rápido fechar os pontos em
aberto do que trocar e-mails.

Obrigado,
Diogo Miranda
Squad AIRA
```

---

## Anexos sugeridos

| Arquivo | O que é |
|---|---|
| `estimativa.csv` | Planilha linha a linha, com preço unitário e origem (verificado × estimado) |
| `respostas-infra.md` | Versão longa destas respostas, com memória de cálculo e referências de código |
| `README.md` | Levantamento completo de 29/07 — inventário, preços derivados da fatura e §9 com os comandos AWS para reproduzir |
