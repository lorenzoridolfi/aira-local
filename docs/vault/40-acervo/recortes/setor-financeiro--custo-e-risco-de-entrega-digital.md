---
tipo: "recorte"
tags: ["acervo/recorte"]
dossie: "setor-financeiro"
slice: "custo-e-risco-de-entrega-digital"
arquivo: "custo-e-risco-de-entrega-digital.md"
ordinal: 7
---
# custo-e-risco-de-entrega-digital

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/dossiers/setor-financeiro/INDEX.md / custo-e-risco-de-entrega-digital.md`.
> Não edite esta nota — edite a fonte e regenere.

**Recorte** do dossiê [[setor-financeiro]] · arquivo `custo-e-risco-de-entrega-digital.md` · [[recorte|o que é um recorte]]

Fontes:

- Banco Central do Brasil — Instruções Normativas BCB nº 574/2024 e nº 615/2025 (disponibilidade e desempenho das APIs do Open Finance)
- Open Finance Brasil — especificação da API Consents 3.0.1 e Dashboard do Cidadão (open data de chamadas)
- OpServices — guia técnico de monitoramento de APIs e SLAs do Open Finance 2026
- Celcoin — controles de segurança em APIs de Open Finance
- Sensedia — observabilidade de APIs 2024
- Cumbuca — infraestrutura Pix e Open Finance regulada 2026
- CTC Tech — Squad as a Service
- Mind Consulting — custo de software houses no Brasil 2026

## Lido por

- [[analista-de-mercado|Analista de Mercado]] — O custo de CONSTRUIR: prazo, esforço em pessoas-mês e custo de squad por capacidade técnica (APIs abertas, consentimento, core legado, emissão via seguradora, motor de decisão), pontos de falha com frequência observada, os 4 multiplicadores que separam uma entrega de 3 meses de uma de 18 (até 10,8x combinados), SLA regulatório do BCB com OPEX por nível, e a régua de maturidade nos três valores exatos que o contrato aceita. Use em QUALQUER conceito que exija integração técnica, **independentemente do segmento do produto**: é a base do risco técnico/operacional e a justificativa da nota de esforço e do prazo. Sem abrir esta slice você não tem lastro para nenhum dos dois.

## Conteúdo

# Custo, Prazo e Risco de Entrega Digital no Ecossistema Aberto (2025/2026)

<!-- Audience: analista-de-mercado. Dados verificáveis com data/fonte;
     o que não estiver aqui deve ser declarado como premissa — nunca inventado como fato.
     Esta slice cobre o CUSTO DE CONSTRUIR. O tamanho do mercado de seguros está em
     `seguros-open-insurance-mercado.md`; a regulação e a arquitetura SPOC, em
     `fraude-autenticacao-open-finance.md` e `estrutura-e-regulacao.md`. -->

## Custo e prazo por capacidade técnica

O mercado brasileiro de alocação de engenharia (squad outsourcing) opera entre R$ 15.000 e R$ 45.000 por desenvolvedor/mês, conforme senioridade e especialização em protocolos criptográficos e arquitetura financeira (Mind Consulting, 2026). Uma squad completa de integração financeira — tech lead, 2 desenvolvedores sênior, QA, DevOps/SRE e product owner — custa **R$ 120.000 a R$ 250.000 por mês** (CTC Tech, 2026).

O caminho escolhido move o prazo mais que qualquer outra decisão. Construir infraestrutura própria de Instituição de Pagamento (IP) ou Iniciador de Transação de Pagamento (ITP), com homologação direta no BCB, leva **24 a 36 meses** entre tramitação regulatória e engenharia. Adotar conector pré-integrado ou proxy regulado reduz o time-to-market para **2 a 4 meses** (proxy dedicado) ou **4 a 8 semanas** (SaaS gerenciado), cortando até 60% do custo fixo inicial e convertendo capital em despesa variável por volume transacional (Cumbuca, 2026).

| Capacidade técnica | Prazo (meses) | Esforço (pessoas-mês) | Custo de squad (R$ mil) | Drivers de complexidade |
|---|---|---|---|---|
| Consumo e exposição de APIs Open Finance / Open Insurance | 3 a 6 | 12 a 24 | 300 a 750 | Certificação FAPI OpenID, mTLS com ICP-Brasil, DCR, homologação de esquemas |
| Esteira de consentimento e identidade | 2 a 4 | 8 a 16 | 200 a 500 | Máquina de estados OAuth 2.0/OpenID, renovação, revogação, interface de gestão |
| Integração com core bancário ou segurador legado | 4 a 10 | 20 a 50 | 500 a 1.500 | Mainframe COBOL, mensageria proprietária, ausência de wrapper REST, rotina batch |
| Emissão, apólice e endosso via seguradora parceira | 3 a 7 | 12 a 28 | 300 a 850 | Protocolos heterogêneos (SOAP/REST), barramento de bilhetagem, validação de estipulação |
| Motor de decisão e subscrição em tempo real | 2 a 5 | 8 a 20 | 200 a 600 | Consulta assíncrona a bureaus, modelo de propensão, regra de crédito, timeout < 400 ms |
| Observabilidade e compliance regulatório | 1 a 3 | 4 a 10 | 100 a 300 | Telemetria P95/P99, guarda imutável de log de auditoria, relatório ao regulador |

Compilado de projetos de integração no ecossistema brasileiro (Celcoin 2026, Sensedia 2024, CTC Tech 2026).

## Pontos de falha e frequência observada

A operação diária diverge da especificação. A taxa de insucesso nas chamadas de gestão de consentimento do Open Finance é de **14,1% do volume total de requisições** — timeout de sessão, falha de autenticação na transmissora, inconsistência de token.

Na máquina de estados do consentimento, `AWAITING_AUTHORISATION` **expira em 60 minutos** se o cliente não concluir autenticação e confirmação, e o registro transita para `REJECTED`. Um `DELETE` sobre consentimento já `REJECTED` retorna obrigatoriamente **HTTP 422**, o que exige tratamento explícito na camada de integração para não abrir laço infinito de reprocessamento. A revogação precisa propagar em **menos de 500 ms** sob carga sintética de 1.000 requisições simultâneas.

| Ponto de falha | Frequência observada | Mecanismo | Mitigação / fallback |
|---|---|---|---|
| Insucesso na gestão de consentimento | 14,1% das requisições | Timeout no redirecionamento, token expirado, erro no servidor transmissor | Reagendamento assíncrono por push e fallback para oferta com dado cadastral interno |
| Latência elevada do participante transmissor | 3,2% a 6,8% do tráfego em pico | Saturação do upstream excedendo o tempo limite | Circuit breaker em 2,5 s e oferta genérica não personalizada |
| Consentimento expirado sem renovação | 35,0% a 48,0% ao ano | Falta de engajamento e ausência de gatilho contextual de renovação no app | Régua de lembretes iniciada 30 dias antes da expiração |
| Incompletude ou assimetria do dado recebido | 8,5% das consultas de extrato/apólice | Campo opcional não preenchido por instituição menor, falha de mapeamento | Sanitização do payload e inferência de atributo antes da carga no motor |
| Expiração de certificado mTLS / ICP-Brasil | Pontual, de alto impacto | Chave vencida no Diretório de Participantes bloqueia todo o tráfego | Monitoramento sintético com alerta 30 dias antes do vencimento |
| Rejeição por HTTP 422 ou 408 | 0,5% a 1,2% das chamadas válidas | Erro de regra de negócio (422) ou timeout de rede (408) | Exceção tratada na máquina de estados, sem nova chamada automática |

Consolidado de monitoramento e open data do ecossistema (BCB 2024, Open Finance Brasil, OpServices 2026, Celcoin 2026).

## Os multiplicadores de esforço

A distância entre uma entrega de 3 meses e um projeto de 18 está nos fatores de ambiente, não no escopo nominal:

**esforço_total_pm = esforço_base_pm × fator_core × fator_parceiros × fator_regulatório × fator_operação**

onde `esforço_base_pm` é a soma dos prazos nominais das capacidades acima em condições ideais de arquitetura nativa em nuvem.

| Fator | Condição | Multiplicador |
|---|---|---|
| **core** | Microsserviços em nuvem com API REST documentada | 1,0 |
| | Core sobre barramento de integração intermediário (ESB/SOA) | 1,5 a 1,8 |
| | Mainframe COBOL, batch noturno, sem wrapper REST nativo | 2,5 a 3,5 |
| **parceiros** | Um único parceiro com API aberta padronizada | 1,0 |
| | 2 a 4 parceiros com arquiteturas heterogêneas (REST + SOAP + arquivo) | 1,4 a 2,0 |
| | Mais de 5 parceiros e corretores estipulantes sem padronização | 2,0 a 2,8 |
| **regulatório** | Infraestrutura de terceiro pré-certificada (BaaS ou proxy regulado) | 1,0 |
| | Certificação FAPI OpenID, mTLS e credenciamento como IP/ITP no BCB | 1,8 a 2,2 |
| | Credenciamento como SPOC junto à SUSEP no Open Insurance | 2,0 a 2,5 |
| **operação** | Straight-through processing, 100% automatizado | 1,0 |
| | Esteira híbrida com análise manual em mesa de crédito ou subscrição | 1,4 a 1,7 |
| | Conciliação financeira e contábil manual por falta de extrato padronizado | 1,8 a 2,2 |

Exemplo trabalhado — cross-sell de seguros com esforço base de 10 pessoas-mês, sobre core COBOL (3,0), com 3 seguradoras de API proprietária (1,8), exigindo credenciamento próprio como SPOC (2,0), em fluxo totalmente automatizado (1,0):

`10 × 3,0 × 1,8 × 2,0 × 1,0 = 108 pessoas-mês`

O multiplicador combinado de **10,8x** transforma uma estimativa teórica de 3 meses com squad de 3 a 4 pessoas num programa de ~18 meses com equipes em paralelo. É esse fator, e não o escopo, que decide o prazo.

## SLA regulatório e custo de sustentação

O BCB fixa disponibilidade e desempenho compulsórios para as APIs do Open Finance nas Instruções Normativas BCB nº 574/2024 e nº 615/2025; a SUSEP aplica diretrizes análogas ao Open Insurance. A conta oficial é:

**disponibilidade = (requisições_2XX + requisições_422) / requisições_válidas_totais**

com o denominador somando 2XX, 5XX, 408 (timeout de rede) e 422 (regra de negócio tratada). Ou seja: **5XX e 408 derrubam a nota; 422 não** — erro de negócio tratado conta como disponibilidade.

- Disponibilidade diária mínima: **95,0%**
- Disponibilidade de longo prazo (média móvel de 90 dias): **99,5%**
- Latência do endpoint de token: **abaixo de 300 ms no P95**
- Rate limiting: **2.000 TPM** em APIs de alta frequência, **1.500 TPM** em média-alta

| Nível de SLA | Uptime alvo | Arquitetura requerida | OPEX mensal |
|---|---|---|---|
| 1 — conformidade básica | 95,0% a 99,0% | Monolito ou microsserviços em AZ única, monitoramento básico, suporte comercial | R$ 25 mil a R$ 45 mil |
| 2 — padrão de mercado | 99,5% a 99,9% | Multi-AZ em nuvem híbrida, monitoramento sintético de jornada, SRE em sobreaviso | R$ 60 mil a R$ 110 mil |
| 3 — payment grade | 99,99% | Proxy regulado dedicado, failover entre regiões (RTO < 4 h, RPO < 15 min), NOC 24/7, mitigação DDoS | R$ 150 mil a R$ 300 mil |

O nível 2 é o piso para atender os 99,5% de 90 dias que a norma exige — o nível 1 cumpre o mínimo diário mas não sustenta a média.

## Régua de maturidade de entrega

Os três valores abaixo são exatamente os que o contrato do comitê aceita em `maturidade`. Classifique por evidência técnica, não por convicção.

| Maturidade | Evidência técnica exigida | Prazo e custo residuais | Decisão recomendada |
|---|---|---|---|
| **exploratório** | API sem documentação pública nem sandbox acessível; core legado sem mapeamento de interface; sem minuta contratual com parceiro; premissa de integração sem validação de payload | Prazo > 9 meses; custo > R$ 1,5 milhão | Não aprovar piloto. Só ciclo de descoberta/PoC de até 60 dias com orçamento delimitado |
| **validável** | API testada em sandbox com taxa de sucesso comprovada; parceiro segurador ou BaaS em homologação; esteira de consentimento com mocks funcionais; P95 aferido em teste de carga | 3 a 6 meses; R$ 400 mil a R$ 900 mil | Autorizar MVP de escopo fechado, com fallback operacional definido |
| **pronto para piloto** | Certificados ICP-Brasil e mTLS ativos no Diretório de Participantes; FAPI OpenID auditado; integração com core testada em volumetria real; SLA acima de 99,5% comprovado; liquidação e conciliação automatizadas | 1 a 2 meses; abaixo de R$ 200 mil | Liberar piloto comercial controlado em fatia delimitada da base (5% a 10% dos correntistas ativos) |

## Lacunas conhecidas

- **OPEX do Open Insurance depois do go-live não tem dado público.** Não há série consolidada de custo de manutenção de SPOC e de consumo de API após 12 meses em escala — o ecossistema segurador aberto ainda é incipiente (duas entidades credenciadas como SPOC no início de 2025: CA2C e Open Power). Ver `fraude-autenticacao-open-finance.md` para a arquitetura.
- **A latência oficial é de borda, não de ponta a ponta.** O BCB mede o tempo de resposta no servidor da instituição transmissora. Não existe série pública do que a rede móvel, o SDK do app e a checagem antifraude local acrescentam — a experiência real do cliente é pior que o número regulatório, em magnitude não medida.
- **Modernizar mainframe COBOL não tem custo médio utilizável.** As estimativas de wrapper REST sobre core legado em banco Tier 1 vão de R$ 5 milhões a R$ 50 milhões. Dispersão de 10x não permite fixar média sem diagnóstico da arquitetura interna da instituição — use o `fator_core` e declare a premissa.
- **Falha em API de emissão no Open Insurance não está publicada.** Os 14,1% de insucesso são de consentimento no Open Finance. Transmissão de proposta, emissão de apólice e aviso de sinistro via SPOC não têm taxa consolidada pela SUSEP nem pela Estrutura de Governança.
- **O `fator_parceiros` está expresso como FAIXA por banda, não como taxa por parceiro.** A fonte descrevia "1,4 por parceiro adicional", o que não reproduz o exemplo trabalhado (3 parceiros usando 1,8). A faixa 1,4 a 2,0 para 2 a 4 parceiros é consistente com o exemplo; ao citar, declare qual leitura está usando.
