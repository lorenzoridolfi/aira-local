# Respostas à infraestrutura — dimensionamento do ambiente de produção

**Data:** 2026-07-31
**Solicitante:** Diogo Miranda — Squad AIRA
**Spec de origem:** [`README.md`](./README.md) + [`estimativa.csv`](./estimativa.csv) — *Estimativa de custo AWS — homologação → produção* (2026-07-29)
**Conta de referência:** AIRA-DEV `546494700342` · us-east-1

> Todos os números marcados **[medido]** vêm de leitura da conta viva (Cost Explorer +
> AWS CLI, somente leitura) ou do código-fonte da plataforma. Os marcados **[estimado]**
> são projeções com o driver técnico explicitado. Os marcados **[decisão pendente]**
> dependem de definição de negócio e estão listados no §10.

---

## Quadro-resumo

| # | Pergunta | Resposta curta |
|---|---|---|
| 1 | O que são os 500 usuários? | **Usuários ativos por dia (DAU)** do piloto — não é base cadastrada nem simultâneos |
| 2 | Simultâneos (média / pico) | **~15–20 em média · 50 no pico** |
| 3 | Operações e req/min | ~3M req/mês no ALB; **mas a carga real não é req/s — são conexões SSE de minutos** |
| 4 | Processamento pesado? | **Sim** — LLM (Azure OpenAI, fora da AWS), geração paralela de personas, PDF, embeddings |
| 5 | Dados e conexões | RDS 20 GB hoje → **100 GB em 12 meses**; **~80 conexões** em regime, ~160 no pico |
| 6 | Disponibilidade | **Multi-AZ desde o início** — SLA alvo 99,9% |
| 7 | Desligar fora do horário? | **Não em produção.** Homolog sim (economia de até 30% do Fargate) |
| 8 | Autoscaling | **min 2 / max 4** para os stateless (CPU 65%); **squad e personas exigem métrica própria** — ver §8 |

---

## 1. O que representam os 500 usuários

**Usuários ativos por dia.** É a premissa nº 2 já validada na estimativa de 29/07:
*"Piloto: ~500 usuários/dia, 20–50 execuções concorrentes no pico"*.

Para deixar sem ambiguidade:

| Interpretação | Vale para este número? |
|---|---|
| Total de usuários cadastrados | ❌ Não. A base cadastrada não foi definida e **não é ela que dimensiona** — usuário cadastrado inativo custa apenas linha de banco |
| **Usuários ativos por dia (DAU)** | ✅ **Sim — é este** |
| Pico de usuários simultâneos | ❌ Não. O simultâneo é ~10× menor (ver §2) |

---

## 2. Usuários simultâneos — média e pico

**[estimado]** — derivado do DAU, com a memória de cálculo aberta:

```
500 sessões/dia ÷ jornada útil de 8 h (480 min)
sessão média de ~15 min de permanência
→ 500 × 15 ÷ 480 ≈ 15,6 usuários simultâneos em média
→ fator de pico 3× (concentração pós-almoço / fim de tarde) ≈ 47
```

| Métrica | Valor |
|---|---:|
| Simultâneos — média na janela útil | **~15–20** |
| Simultâneos — pico | **~50** |
| Execuções concorrentes de IA no pico | **20–50** (premissa já validada) |

⚠️ **O número que dimensiona não é o de usuários, é o de execuções concorrentes.** Um
usuário navegando custa quase nada; um usuário rodando um squad segura uma conexão SSE
por vários minutos e mantém threads ocupadas. É por isso que "50 simultâneos" e
"50 execuções concorrentes" produzem contas de infraestrutura completamente diferentes —
e nós projetamos pelo segundo.

---

## 3. Operações e volume de requisições

### Operações reais da plataforma

| Operação | Serviço | Perfil de carga |
|---|---|---|
| Login / refresh de token | `api-auth` + `api-gateway` | REST curto, alta frequência |
| Navegação na SPA (listas, detalhes, catálogo) | `api-app`, `api-gateway`, `api-squad` | REST curto, I/O-bound |
| Criar grupo e **gerar personas** | `api-personas` | **SSE longo** + LLM, geração paralela |
| Criar questionário com IA / rodar entrevista | `api-personas` | **SSE longo** + LLM |
| **Triagem e execução de squad** | `api-squad` | **SSE de minutos** + LLM em fan-out |
| Exportar PDF de grupo de personas | `api-personas` | CPU em rajada |
| Ingestão / embeddings (RAG) | Bedrock (Cohere Embed 4) | assíncrono, baixo volume |

### Volume

| Métrica | Hoje (homolog) | Produção piloto |
|---|---:|---:|
| Requisições no WAF | **~33 mil/mês** [medido] | **~3 milhões/mês** [estimado] |
| LCU do ALB | **$0,0165/mês** [medido] | ainda dentro da LCU mínima |
| Requisições por usuário/dia | — | ~60–100 [estimado] |
| **Requisições por usuário/minuto** | — | **~5–10 em rajada de interação**, ~0 no restante |

### ⚠️ O ponto que muda o desenho

**A carga desta plataforma não é medida em requisições por segundo.** O trabalho pesado
acontece dentro de **uma única requisição que fica aberta por minutos** (Server-Sent
Events), enquanto o backend aguarda o Azure OpenAI. Consequências diretas para a infra:

- O ALB precisa de **idle timeout maior que a execução mais longa** (hoje o timeout de
  síntese do motor é de **300 s** — `CREW_SYNTH_TIMEOUT`, e o de chamada de LLM é de
  **120 s** — `CREW_LLM_TIMEOUT`). Idle timeout padrão de 60 s derruba a sessão do usuário.
- **CPU média é um péssimo sinal de saturação** aqui: a task fica ocupada e ociosa de CPU
  ao mesmo tempo. Ver §8.
- Já existe um chamado aberto de conexão SSE caindo por volta de 2 min em dev — o
  dimensionamento de produção precisa considerar esse comportamento resolvido.

---

## 4. Processamentos pesados

**Sim, e eles são o núcleo do produto.**

| Processamento | Onde roda | Impacto na infra AWS |
|---|---|---|
| **Inferência de LLM (principal)** | **Azure OpenAI — fora da AWS** | Não aparece nesta fatura. Gera **egress pela NAT** e segura a task esperando resposta |
| Embeddings | Bedrock (Cohere Embed 4) | **$0,11/mês** hoje [medido] — irrelevante |
| Geração paralela de personas | `api-personas` (Fargate) | Rajada de CPU + várias chamadas de LLM em paralelo |
| Execução de squad (fan-out multiagente) | `api-squad` (Fargate) | Até **4 threads por sessão** (`CREW_MAX_WORKERS=4`) |
| Exportação de PDF | `api-personas` | Rajada de CPU e memória |
| Ingestão RAG / indexação | assíncrono | Baixo volume no piloto |

> 🔴 **Alerta orçamentário:** o custo de inferência de LLM **não está** nos $1.057/mês
> desta estimativa, porque roda no Azure. Para um produto LLM-native ele tem grande
> chance de **superar toda a infraestrutura AWS**. Precisa ser uma linha de orçamento
> separada — não é omissão da estimativa, é escopo de outra fatura.

### 🔴 Limite de concorrência no código — precisa entrar no dimensionamento

Medido em `apps/api-ai-squad/src/routes/sessions.py` e `src/config.py`:

- `CREW_MAX_CONCURRENT_SESSIONS = 4` — é um semáforo **por processo**, ou seja,
  **4 execuções simultâneas por task**. A 5ª recebe erro de limite atingido.
- Com as **2 tasks** previstas para produção, o teto é **8 execuções simultâneas** —
  contra as **20–50 do pico**. **O piloto bate no limite antes de bater no hardware.**

Duas alavancas, e a escolha entre elas precisa de teste de carga:

1. **Elevar `CREW_MAX_CONCURRENT_SESSIONS`.** O trabalho é dominado por espera de rede
   (Azure OpenAI), não por CPU — provavelmente uma task de 2 vCPU sustenta bem mais que 4.
   É a alavanca barata.
2. **Elevar o número de tasks** do `api-squad` (max 4 → 8+). É a alavanca cara, e sozinha
   não resolve por causa do item abaixo.

### 🔴 Blocker arquitetural para escalar o `api-squad` horizontalmente

Medido em `apps/api-ai-squad/src/events.py` e `src/session_live.py` (o próprio código
documenta a limitação): **o broker de eventos SSE, o estado vivo da sessão e o semáforo
de concorrência vivem na memória do processo.**

Efeito prático: com 2+ tasks atrás do ALB, o navegador pode abrir o stream SSE numa task
diferente daquela que está executando a sessão — e **não recebe evento nenhum**.

Isso precisa ser tratado **antes** de subir a segunda task do `api-squad`. Duas saídas:

| Solução | Responsável | Observação |
|---|---|---|
| **Stickiness no target group do ALB** (cookie de aplicação) | **Infra** | Mitigação imediata, sem mudança de código. Não sobrevive à morte da task |
| Externalizar broker/estado para **Redis pub/sub** | Squad AIRA | Solução definitiva. O ElastiCache já está previsto na estimativa |

**Pedido concreto à infra:** habilitar stickiness no target group do `api-squad` no
ambiente de produção, enquanto tratamos a externalização para Redis do nosso lado.

---

## 5. Dados, crescimento e conexões de banco

### Volume

| Recurso | Hoje [medido] | Produção — 12 meses [estimado] | Crescimento mensal |
|---|---:|---:|---:|
| RDS PostgreSQL | **20 GB** | **100 GB** | ~6 GB/mês |
| S3 (7 buckets) | **26 GB** | 100 GB | ~6 GB/mês |
| ECR (2 repositórios) | **~6 GB** | 20 GB | cresce por build — **exige lifecycle policy** |
| Ingestão CloudWatch Logs | ~190 MB/mês | ~25 GB/mês | proporcional ao tráfego |

Drivers do crescimento do RDS: personas geradas e seus atributos, sessões e histórico de
execução do squad, entrevistas e respostas, corpus do motor.

> 🔴 **15 log groups estão hoje com retenção "nunca expira"** [medido]. Em produção isso
> precisa nascer com **90 dias**. Hoje o custo é invisível porque o volume é novo; sem
> política, cresce para sempre e um bug em laço de log vira conta de centenas de dólares.

### Conexões simultâneas no banco

Medido diretamente na configuração de cada serviço:

| Serviço | Pool por processo | 2 tasks (regime) | 4 tasks (pico) |
|---|---:|---:|---:|
| `api-squad` (SQLAlchemy) | 5 + 10 overflow = **15** | 30 | 60 |
| `api-personas` (SQLAlchemy) | 5 + 10 overflow = **15** | 30 | 60 |
| `api-app` (Prisma) | ~5 (padrão por vCPU) | 10 | 20 |
| `api-auth` (Prisma) | ~5 (padrão por vCPU) | 10 | 20 |
| `api-gateway` / `front` | sem banco | 0 | 0 |
| **Total** | | **~80** | **~160** |

**Cabe com folga na instância proposta.** Um `db.t4g.medium` (4 GB) tem, pela fórmula
padrão do RDS, **~450 conexões máximas**. Mesmo se o `api-squad` for para 8 tasks por
causa do §4, o total fica em ~220 — ainda dentro.

**Não é necessário RDS Proxy neste porte.** Ele passa a fazer sentido se o `api-squad`
ultrapassar ~10 tasks ou se migrarmos para funções serverless.

---

## 6. Disponibilidade

**Multi-AZ desde o início.** É a premissa nº 3, já validada, e é o que sustenta metade
do salto de custo de homolog para produção.

| Componente | Homolog hoje [medido] | Produção |
|---|---|---|
| Tasks Fargate | 1 por serviço | **2 por serviço, em AZs distintas** |
| RDS | Single-AZ `db.t3.small`, **deletion protection OFF** | **Multi-AZ `db.t4g.medium` gp3, deletion protection ON** |
| ElastiCache | **1 nó, sem replication group** (sem failover) | **primary + réplica em AZ distinta, failover automático** |
| NAT Gateway | **1, em uma única AZ** | **2 (um por AZ)** |
| GuardDuty | **não habilitado** | habilitado |

- **SLA alvo:** 99,9%
- **DR:** backup-restore, retenção de **30 dias**
- **AZs:** 2 (não 3 — a terceira AZ adiciona um terceiro NAT e mais tráfego cross-AZ)

⚠️ **Os dois itens que costumam ser cortados e que quebram o desenho:**

1. **O segundo NAT Gateway não é redundância opcional.** Com um único NAT, a falha da AZ
   dele derruba o egress **das duas AZs** — e o Multi-AZ do resto vira teatro. Cortá-lo
   economiza $33/mês e invalida o SLA de 99,9%.
2. **A réplica do ElastiCache é exigência do 99,9%.** Hoje há um nó sem replication group:
   perder o nó é perder todo o cache de uma vez, com *stampede* no RDS logo em seguida.

### 🟠 Risco de rede que precisa ser decidido agora

**A VPC atual é um `/24`** (`vpc-05944af3b3a064db7`, `172.18.32.0/24` = 256 IPs) [medido].
Cada task Fargate consome um IP de ENI. Com 12 tasks, 2 NATs, endpoints e ALBs em 2 AZs,
o espaço aperta — e **um evento de autoscaling pode falhar por exaustão de IP**.

Não é custo, é **risco de indisponibilidade**, e corrigir depois **exige recriar a VPC**.
Recomendação: produção nasce em VPC nova com `/20` ou maior.

---

## 7. Desligamento fora do horário comercial

| Ambiente | Pode desligar? | Detalhe |
|---|---|---|
| **Produção** | **❌ Não** | Ambiente com usuários e dados reais. Nem RDS, nem cache, nem ALB. O que é aceitável é o autoscaling **reduzir ao piso de 2 tasks** fora do pico — o que já está previsto |
| **Homologação** | **✅ Sim** | Uso é de horário comercial em dias úteis. Desligar corta **até 30% do bloco de Fargate** |

Se o piloto for explicitamente restrito a horário comercial e houver aceite formal de
indisponibilidade noturna, existe economia adicional — mas isso é **[decisão pendente]**
de produto, não de infraestrutura, e não está considerada nos $1.057/mês.

---

## 8. Autoscaling — capacidade mínima, máxima e métrica

### Configuração proposta

| Serviço | CPU/RAM | Min | Max | Métrica de escalonamento |
|---|---|---:|---:|---|
| `api-gateway` | 1 vCPU / 2 GB | 2 | 4 | CPU 65% (target tracking) |
| `api-app` | 1 vCPU / 2 GB | 2 | 4 | CPU 65% |
| `api-auth` | 1 vCPU / 2 GB | 2 | 4 | CPU 65% |
| `front` | 1 vCPU / 2 GB | 2 | 4 | CPU 65% |
| **`api-squad`** | **2 vCPU / 4 GB** | **2** | **4 (rever para 8 — ver §4)** | **métrica própria — ver abaixo** |
| **`api-personas`** | **2 vCPU / 4 GB** | **2** | **4** | **métrica própria — ver abaixo** |

Hoje é **min 1 / max 2** [medido] — `max 2` não dá margem alguma sobre um piso de 2.

### ⚠️ Por que CPU não serve para `api-squad` e `api-personas`

Essas duas tasks passam a maior parte da execução **bloqueadas esperando o Azure OpenAI**.
Elas ficam **100% ocupadas com CPU baixa**. Escalar por CPU nelas produz os dois erros:
não escala quando está saturada e escala quando não precisa.

**Métrica correta:** número de **execuções concorrentes ativas** contra o teto de
`CREW_MAX_CONCURRENT_SESSIONS`.

| Papel | Ação |
|---|---|
| **Squad AIRA** | Publicar métrica customizada no CloudWatch com as sessões ativas por task |
| **Infra** | Criar a política de target tracking sobre essa métrica (alvo: ~70% do teto por task) |

**Enquanto a métrica customizada não existir**, use `ALBRequestCountPerTarget` como
aproximação — ela conta a abertura da conexão SSE, o que é um sinal melhor que CPU,
ainda que imperfeito (não enxerga a duração).

### Parâmetros de escalonamento

| Parâmetro | Valor | Motivo |
|---|---|---|
| Scale-out cooldown | 60 s | Boot de task Fargate + warm-up |
| Scale-in cooldown | **300 s** | **Crítico:** scale-in agressivo mata task com SSE aberto e derruba a execução do usuário |
| Deregistration delay (target group) | **≥ 300 s** | Igual ao `CREW_SYNTH_TIMEOUT` — dá tempo da execução em andamento terminar no deploy |
| Idle timeout do ALB | **≥ 300 s** | Menor que isso derruba SSE longo (ver §3) |

---

## 9. Custo resultante

| Cenário | Mensal | Anual |
|---|---:|---:|
| Otimista (−20%) | $845 | $10.144 |
| **Base — Multi-AZ + Savings Plan 1 ano** | **$1.057** | **$12.680** |
| Pessimista (+20%) | $1.268 | $15.216 |

- Homolog hoje: **~$490/mês** [medido] → produção = **2,15×**, com cada linha justificada
- **Homolog continua existindo em paralelo** → conta total ≈ **$1.547/mês**
- **Imposto de 13,4%** (gross-up Brasil) já incluso — verificado em 2 faturas
- Savings Plan de 1 ano sem upfront: economia de **$177/mês (~$2.126/ano)**
- ⚠️ **Não inclui o custo de LLM (Azure OpenAI)** — linha orçamentária separada

Se o `api-squad` precisar ir para 8 tasks (§4), some ~**$130/mês** ao bloco de compute.

---

## 10. Decisões que ainda dependem de vocês / do negócio

| Item | Impacto |
|---|---|
| **Produção é conta AWS separada?** | ±$40/mês e muda a estratégia de Savings Plan (é por conta/organização) |
| **Produção precisa de conectividade com a rede MJV?** | O attachment do Transit Gateway custa **$36,50/mês** e o TGW pertence à conta `286776650372`. Se não houver dependência, é corte imediato de ~$438/ano |
| **VPC nova com faixa maior que /24?** | Risco de indisponibilidade por exaustão de IP; irreversível sem recriar a VPC |
| **RPO/RTO formais do "backup-restore"** | Se o RTO exigido for < 1 h, backup-restore não entrega e o desenho vira pilot light (+~$150/mês) |
| **Janela de uso do piloto é horário comercial?** | Até 30% do Fargate |
| **Métricas reais de CPU/memória das tasks** | ±40% no maior bloco de custo. Hoje **não há Container Insights** — "1 vCPU" é herança, não dimensionamento. Recomendo habilitar em homolog antes de comprometer 12 tasks em produção |

---

## 11. Otimizações já mapeadas (não aplicadas na estimativa base)

| Ação | Economia | Esforço |
|---|---:|---|
| **Migrar Fargate para ARM64/Graviton** — hoje roda x86 por omissão de `runtimePlatform` | **$95–110/mês** | Rebuild das imagens em ARM |
| **Consolidar os 2 ALBs** — `loadBalancer02` atende só o target group do front | **$16,43/mês** | Baixo |
| **Reserved Instance no RDS** (1 ano, sem upfront) | ~$27/mês | Nenhum |
| **Reserved Node no ElastiCache** (1 ano) | ~$14/mês | Nenhum |
| Fargate Spot **apenas no front** (nunca em squad/personas — Spot interrompe SSE) | até 70% no front | Médio |
| Retenção de logs 90 d + lifecycle policy no ECR | cresce com o tempo | Trivial |

---

*Documento gerado a partir da spec `.specs/features/finops-estimativa-producao/`.
Método reproduzível em §9 do README — todas as chamadas AWS são somente leitura.*
