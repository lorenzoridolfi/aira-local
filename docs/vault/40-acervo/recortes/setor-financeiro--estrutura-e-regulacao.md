---
tipo: "recorte"
tags: ["acervo/recorte"]
dossie: "setor-financeiro"
slice: "estrutura-e-regulacao"
arquivo: "estrutura-e-regulacao.md"
ordinal: 9
---
# estrutura-e-regulacao

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/dossiers/setor-financeiro/INDEX.md / estrutura-e-regulacao.md`.
> Não edite esta nota — edite a fonte e regenere.

**Recorte** do dossiê [[setor-financeiro]] · arquivo `estrutura-e-regulacao.md` · [[recorte|o que é um recorte]]

Fontes:

- Relatório de Estabilidade Financeira BCB Abr/2025
- Pesquisa Febraban de Tecnologia Bancária 2025
- Relatório de Política Monetária BCB Dez/2025
- FinFacts 2026 Google Cloud/R/GA
- Demarest Boletim Mar/2025
- Relatório Exaustivo sobre a Adoção
- Uso e Trajetória do Open Finance no Brasil e Perspectivas Globais 2026

## Lido por

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] — Reguladores, marcos normativos e infraestrutura habilitadora (PIX, Open Finance, BaaS, Drex). Âncora principal de realismo desta lente: abra quando o conceito depender do que a norma permite, exige ou proíbe.
- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] — Infraestrutura habilitadora (PIX, Open Finance, BaaS, Drex) e marcos regulatórios que tornam certos modelos de parceria viáveis ou exigidos.
- [[expert-em-tecnologia|Expert em Tecnologia]] — Base sobre infraestruturas técnicas (PIX, Open Finance, BaaS, Drex) e movimentos de players para ancorar o que já está tecnicamente em produção versus o que ainda é promessa.
- [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]] — Base sobre o Sistema Financeiro Nacional, reguladores e infraestruturas (PIX, Open Finance, BaaS, Drex) para ancorar quais restrições regulatórias são vinculantes e onde a conformidade é inegociável.

## Conteúdo

# Setor Financeiro — Estrutura, Regulação e Infraestrutura

<!-- Audience: especialista-de-setor-financeiro, especialista-em-parcerias-e-ecossistema,
     expert-em-tecnologia, gestora-de-risco-e-compliance. Dados verificáveis com data/fonte; o que
     não estiver aqui deve ser declarado como premissa — nunca inventado como fato. -->

## Identidade e papel no ecossistema

O SFN é simultaneamente um dos mais regulados e mais férteis para inovação no mundo. O BCB atua como **arquiteto ativo** — construiu PIX e Open Finance como bens públicos, forçando modernização dos incumbentes e reduzindo o CAC dos novos entrantes.

**Concentração em queda lenta (Fonte: REF BCB Abr/2025):**

| Indicador | 2022 | 2023 | 2024 |
|---|---|---|---|
| IHHn — Ativos Totais | 0,0896 | 0,0881 | 0,0870 |
| IHHn — Depósitos Totais | 0,0966 | 0,0944 | 0,0919 |
| RC4 — Ativos Totais | 56,0% | 55,3% | 54,7% |
| RC4 — Operações de Crédito | 58,6% | 57,8% | 57,9% |

A desconcentração é mais acentuada em depósitos (contas digitais) do que em crédito (incumbentes ainda dominam).

Nubank: 112M clientes no Brasil (2025) = >60% da população adulta economicamente ativa com vínculo.

## Lógica econômica

**Crédito** continua sendo a principal engrenagem de receita. Spread bancário estruturalmente alto — decomposição: inadimplência (maior fatia) + custo de captação + compulsório + cunha fiscal + custos administrativos. Crescimento projetado do saldo de crédito SFN: 9,4% em 2025, 8,6% em 2026 (Relatório de Política Monetária BCB Dez/2025).

**Meios de pagamento:** Teto da TIC (Tarifa de Intercâmbio) de cartões pré-pagos reduzido a 0,7% pelo BCB — destruiu a margem assimétrica de fintechs emissoras (eram até 2%). Estimativa de impacto: redução de 60%-70% no faturamento de startups emissoras. PIX vaporizou receitas de TED/DOC.

**Cross-sell como única via sustentável:** conta corrente/pagamento como "loss leader"; monetização real em investimentos, seguros e crédito. Banco Inter: índice de eficiência 43,8% (2026), R$ 1,7T anualizado em transações. PicPay: lucro líquido triplicado no 1S2026, 7M apólices de seguros ativas.

**IA como alavanca de margem:** Nubank reportou lucro de US$895M no 4T2025 via novo modelo de IA para limites preditivos de crédito de baixo risco. Budget bancário em IA: +61% (Febraban 2025/2026), R$48B investidos em tecnologia.

## Reguladores e marcos normativos

| Regulador | Escopo |
|---|---|
| BCB (Banco Central do Brasil) | Sistema de pagamentos, política monetária, prudencial bancário, licenças SCD/SEP/IP |
| CMN (Conselho Monetário Nacional) | Diretrizes macroeconômicas, complementa BCB nas resoluções conjuntas |
| CVM (Comissão de Valores Mobiliários) | Mercado de capitais, FIDCs, debêntures, distribuidoras |
| SUSEP | Seguros, previdência privada, resseguros |
| ANPD | Dados pessoais — aplica LGPD transversalmente ao setor |

**Marcos normativos críticos:**

- **Res. CMN 4.656/2018 (SCD e SEP):** criou as fintechs de crédito de capital leve — originação sem captar depósitos, empacotamento via FIDCs. Base legal do modelo de crédito digital.
- **Sandbox regulatório BCB (Res. BCB 55/2020):** permite operação supervisionada de produtos atípicos (DLT, IA, tokenização). Acelerou time-to-market de provas de conceito.
- **Open Finance (Res. Conjunta 1/2020):** dado financeiro como direito do cliente, não ativo do banco. APIs padronizadas obrigatórias. Evoluiu de Open Banking para Open Finance na Fase 4 (2024-2026), incluindo investimentos, previdência, seguros e câmbio.
- **BaaS (Res. Conjunta 16/2025):** regulou a cadeia BaaS dividindo em "Prestadora" (banco/IP licenciado) e "Tomadora" (empresa que oferta interface). Prestadora não pode delegar responsabilidade por PLD/FT, KYC e segurança de fundos. Regime de transição até 31/12/2026. Elevou custo operacional de BaaS e estimula M&A por inviabilizar fintechs incipientes como Prestadoras.
- **Res. BCB 508/out.2025 (prudencial IPs):** exige capital proporcional ao risco sistêmico para IPs grandes — alinhamento com requerimentos de bancos médios tradicionais.
- **Res. CMN 5.265/2025 + Res. Conjunta 15/2025 (nov/2025):** trouxe a portabilidade de crédito para dentro do Open Finance — SLA de liquidação cai de 5 para 3 dias úteis, consentimento 100% digital (sem interação presencial com a instituição credora original), proibição de portabilidades concorrentes sobre o mesmo contrato. Rollout faseado 2026 (crédito pessoal primeiro, consignado depois). Ver `credito-consignado-open-finance.md` para o detalhamento do impacto no mercado de consignado.
- **Reforma Tributária (EC 132/2023):** substitui PIS/Cofins/IPI/ICMS/ISS por IVA Dual (CBS federal + IBS estados/municípios), transição até 2033. 2026 é o ano de teste: alíquota-teste de 1% já em vigor, com data-limite dura em 3/ago/2026 para validação eletrônica de notas fiscais (IBS/CBS obrigatórios) e início do Split Payment (arranjos de pagamento retêm a componente tributária na origem). Ver `mei-autonomos-pejotizacao.md` para o impacto específico em MEI/pequeno negócio (perda de capital de giro informal, dilema do Simples Nacional).

## Infraestrutura habilitadora

**PIX:**
- Lançado nov/2020; opera 24/7/365 via SPI
- 54,7% do total de transações no Brasil (2S2025)
- ~80B transações / R$35,4T movimentados em 2025 (fonte: G1/BCB, fev/2026)
- 900+ instituições conectadas
- Base para novos instrumentos: Pix Parcelado (crédito rotativo)

**Open Finance — Fase 4 (plena 2024-2026):**
- 54M+ consentimentos ativos vinculados a 35M consumidores
- Fase 4: inclui investimentos, previdência, seguros, câmbio
- Gargalo atual: latência entre integração do dado via API e decisão de crédito nos sistemas mainframe legados (batch processing)

**Drex (Real Digital / CBDC):**
- Objetivo: "Delivery versus Payment" via smart contracts em DLT
- Status atual (2025/2026): retorno à fase de desenvolvimento ("drawing board") — tecnologias DLT disponíveis ainda não atendem privacidade + auditabilidade regulatória simultaneamente (sigilo bancário + LGPD + prevenção a PLD/FT)
- Foco migrado para atacado/infraestrutura bancária no médio prazo; varejo bem atendido pelo PIX

**BaaS como distribuição:**
- Qualquer empresa pode oferecer contas, pagamentos, crédito sob o guarda-chuva de uma Prestadora regulamentada
- Exemplo: QI Tech (SCD + DTVM) — US$2B valuation estimado, US$17B em ativos custodiados, US$25B sob gestão, líder em FIDCs (Anbima)

## Open Finance — aprofundamento: adoção, API e benchmark internacional (2026)

Nota de variância entre fontes: os números de consentimentos/contas conectadas citados aqui (relatório específico de Open Finance, corte anterior a 2026) e em `pme-mercado-2026.md` (painel BCB Q1 2026: 160M consentimentos, 100M contas) refletem cortes temporais e metodologias de contagem diferentes — não são contraditórios, apenas trimestres distintos de um sistema em crescimento acelerado (~2M novos usuários/mês). Declare a data da fonte ao citar qualquer um dos dois.

**Escala e demografia PF:** ~55M usuários únicos (CPF+CNPJ) já compartilharam dados ao menos uma vez; ~154M consentimentos ativos (1,45 por usuário, refletindo múltiplos vínculos bancários); 22% dos consentimentos alocados a agentes não-bancários (varejo, companhias aéreas, marketplaces, fidelidade). Perfil do adotante inicial: 53% masculino, 48% entre 25-44 anos. Neobanks capturaram 68% mais usuários únicos que bancos tradicionais — não por falta de interesse do cliente legado (53% das buscas por "como usar Open Finance" vêm de clientes de bancos tradicionais, contra 47% de digitais), mas por fricção de UX: jornada de consentimento em app nativo é menos friccionada que em sistemas legados.

**Os dois vácuos de penetração:** (1) ~8M brasileiros "invisíveis" — contas em ~106 instituições/fintechs de nicho que não participam do fluxo, ~220M relacionamentos financeiros em shadow data, alheios a portabilidade e crédito algorítmico; (2) abstenção deliberada da alta renda — menos de 15% dos investidores "classe A" (renda mensal >R$14 mil) e qualificados (patrimônio >R$1M) deram consentimento ativo. Não é iliteracia digital: é análise custo-benefício — produtos massificados baseados em Open Finance oferecem pouca vantagem tangível a quem já tem wealth management sofisticado, e a API de Câmbio/Renda Variável é subdesenvolvida para esse público.

**Regulação do consentimento — Res. Conjunta nº 7/2023:** flexibilizou o modelo original de validade de 12 meses (que forçava reautenticação completa) para permitir prazos maiores, incluindo indeterminado, e simplificou a renovação — o usuário renova no ambiente da instituição receptora, sem novo redirecionamento completo.

**Jornada Sem Redirecionamento (JSR):** obrigatória a partir de 2026 para instituições detentoras de conta que respondem por 99% das transações do mercado. Usa "Vínculo de Dispositivo" + credenciais FIDO2 — após a autorização inicial, compras subsequentes no mesmo provedor são validadas em background (biometria local), sem saltos entre apps. Puxou o volume de Iniciação de Transação de Pagamento (ITP) de ~7,4M para 64,5M transações/ano (~9x); metade desse volume concentrada no último trimestre analisado.

Deep-dive: `fraude-autenticacao-open-finance.md` — mecânica de dois passos da JSR (enrollment + assinatura), limite de R$500/operação, e a economia da fraude que justifica esse desenho.

**Res. Conjunta nº 14 — nova barreira de capital:** elevou o capital mínimo integralizado exigido para operar como Iniciador de Transação de Pagamento (ITP) e afins de ~R$1M (modelos simplificados anteriores) para uma faixa de R$17M a R$30M. Efeito de mercado: bloqueio prático para fintechs pequenas de crédito alternativo/gestão patrimonial entrarem como operadoras diretas — tende a blindar incumbentes e os grandes Bureaus Gestores de Base de Dados (GBDs) da concorrência direta, consolidando o mercado em vez de abri-lo.

**Concentração de tráfego de API — a tese do "birô de crédito descentralizado":** apesar de mais de 5 bilhões de chamadas de API/semana em 2026, 50% de todo o tráfego se concentra em apenas duas famílias — Contas (Saldos/Movimentações/Limites, >20-26B) e Cartão de Crédito (Faturas/Transações/Limites, >20B). Renda Fixa Bancária (~9,13B) e Empréstimos vêm na sequência. Câmbio é a API mais subutilizada (0,03% do volume — abstenção do público de alta renda) e Open Insurance segue com volume pouco expressivo (uso ainda restrito a back-office de sinistralidade/fraude, não a otimização de prêmio pelo cliente PF). Leitura estratégica: na prática, o ecossistema hoje opera como um birô de crédito descentralizado em tempo real para subscrição de risco — não como plataforma holística de bem-estar financeiro.

**Benchmark internacional — Brasil vs. Reino Unido (Open Banking):**

| Métrica | Open Finance Brasil | Open Banking Reino Unido |
| --- | --- | --- |
| Usuários únicos ativos | ~55 milhões | ~12 a 14,6 milhões |
| Crescimento mensal | ~2.000.000/mês | ~300.000/mês |
| Volume de API | >5 bilhões/semana | 14 a 24 bilhões/ano |
| Intensidade de acesso por cliente | ~12 consultas/dia | ~4,4 consultas/dia |
| Penetração no corporativo (PME) | ~3% | 18% a 20% |
| Filosofia regulatória | Holístico, sistêmico, mandatório desde a origem | Gradual, focado em pagamentos/contas (PSD2), evoluindo para PSD3/PSR/FIDA |

O desenho brasileiro (BCB/CMN, Resolução Conjunta 1/2020) foi sistêmico desde a concepção — abrangeu câmbio, investimentos, seguros e previdência, não só contas de pagamento. O modelo europeu (PSD2, OBIE fundada 2018) começou restrito a dados bancários básicos; a UE só agora debate ampliar o escopo (PSD3/PSR, FIDA) para alcançar o que o Brasil já mandatou em 2020. O gargalo do Reino Unido no B2B (18-20% vs. 3% do Brasil) é atribuído à maturidade prévia de ERPs/clouds contábeis (Xero, Sage, QuickBooks) que já integravam APIs bancárias antes do Open Finance — um habilitador de mercado que o Brasil ainda não tem no mesmo grau.

**Churn de consentimento — por que o cliente revoga:** 97% das queixas de cancelamento citam ausência de benefício financeiro percebido após compartilhar dados (não falha de segurança) — a expectativa do cliente ao ceder acesso contínuo é redução de juros, ampliação de limite ou isenção de tarifa; quando isso não se materializa, manter o consentimento vira "risco sem contrapartida". Entre 21% e 32% das queixas relacionam-se a dessincronia de dados (atrasos de 3 a 48h em bancos menores/corretoras quebram a confiança em agregadores de PFM). ~30% dos casos de reclamação operacional envolvem consentimento percebido como forçado ou habilitado por clique induzido (dark pattern). Falha adicional na ponta de pagamento: picos de até 80% dos pagamentos iniciados via ITP são rejeitados na liquidação final por insuficiência de fundos — a arquitetura ainda não integra checagem de saldo em tempo real durante a jornada, quebrando a promessa de "pagamento invisível".

**Paradoxo positivo — Pix Automático reduz churn de assinatura:** o acoplamento de Iniciação de Pagamento com a liquidação do BC (Pix Automático/cobrança inteligente) eliminou a dependência de recorrência via cartão (que sofre churn passivo por cartão clonado/vencido/limite excedido). Varejistas e SaaS que adotaram Pix Automático registraram queda de 8% a 28% no churn de assinaturas frente ao modelo só-cartão, com compressão de 50% a 65% nos custos de liquidação — argumento de negócio direto para migrar recorrência para o trilho Open Finance/Pix.

## Lacunas conhecidas

- Números de adoção/consentimento variam por corte temporal entre fontes (ver nota de variância acima) — sempre citar a data da fonte, nunca tratar como ponto único.
- Não há índice nacional único e público de "taxa de revogação global" de consentimentos — as taxas de churn citadas vêm de análises qualitativas de reclamações (Reclame Aqui, BACEN), não de dashboard oficial consolidado.
- Detalhamento de custo de compliance da Res. Conjunta 14 por porte de fintech não coberto — declare como premissa ao estimar impacto em um entrante específico.
