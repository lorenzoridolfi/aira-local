---
tipo: "recorte"
tags: ["acervo/recorte"]
dossie: "setor-financeiro"
slice: "credito-consignado-open-finance"
arquivo: "credito-consignado-open-finance.md"
ordinal: 5
---
# credito-consignado-open-finance

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/dossiers/setor-financeiro/INDEX.md / credito-consignado-open-finance.md`.
> Não edite esta nota — edite a fonte e regenere.

**Recorte** do dossiê [[setor-financeiro]] · arquivo `credito-consignado-open-finance.md` · [[recorte|o que é um recorte]]

Fontes:

- Análise Strategy&/PwC Brasil sobre potencial incremental do Open Finance
- Banco Central do Brasil (dados de carteira de crédito consignado 2025/2026)
- Resolução CMN nº 5.265/2025 e Resolução Conjunta nº 15/2025
- Lei nº 14.431/2022

## Lido por

- [[analista-de-mercado|Analista de Mercado]] — Mercado de crédito consignado (INSS/servidor público/CLT): R$6,7bi de potencial incremental via Open Finance, decomposição por segmento, panorama competitivo, spread/teto regulatório, e a portabilidade de crédito integrada ao Open Finance (2025/2026). Use como referência de sizing para oportunidade em crédito consignado ou portabilidade de dívida. Fora desse recorte, use como benchmark de quanto o Open Finance destrava de receita incremental sobre um estoque já existente, declarando a transposição como premissa.

## Conteúdo

# Setor Financeiro — Crédito Consignado e Open Finance

<!-- Audience: analista-de-mercado. Dados verificáveis com data/fonte;
     o que não estiver aqui deve ser declarado como premissa — nunca inventado como fato. -->

## O tamanho da oportunidade: R$ 6,7 bilhões incrementais

Projeções da Strategy&/PwC Brasil estimam que a maturidade do Open Finance pode gerar R$ 42 bilhões em negócios incrementais para o setor financeiro até 2026 (PF + PJ). Desse total, R$ 28 bilhões são exclusivos de pessoa física, concentrados em crédito. O crédito consignado é a segunda maior alavanca dentro desse recorte PF, com R$ 6,7 bilhões de receita incremental estimada — atrás do crédito pessoal não consignado (R$ 6,8 bi) e à frente do crédito imobiliário (R$ 4 bi).

**Importante:** os R$ 6,7 bi não são o volume total da carteira de consignado (que já soma centenas de bilhões de reais) — é a receita adicional capturável especificamente pela eficiência que o Open Finance destrava: redução de fraude/CAC, expansão de base tomadora e, principalmente, aumento de volume de portabilidade/repactuação habilitado pela hipervisibilidade de dados. Metodologia da projeção: extrapolação da curva de adoção do Open Banking britânico (20% da população bancarizada no 5º ano) aplicada à base do SFN.

### Decomposição por segmento de tomador

| Segmento | % da carteira | Taxa média 2025/2026 | Potencial incremental | Racional |
|---|---|---|---|---|
| Servidor público (Federal/Estadual/Municipal) | 54,8% | ~1,60%-2,20% a.m. | R$ 3,1 bi | Maior volume, ticket médio alto (R$10,8 mil); ganho via portabilidade interbancária em massa (baixo risco de crédito, margem apertada) |
| INSS (aposentados/pensionistas) | 38,5% | ~1,39%-1,85% a.m. | R$ 2,4 bi | 44M de elegíveis; ganho vem de redução de fraude/CAC, não de repreçificação de risco (teto regulatório rígido do CNPS) |
| Setor privado (CLT) | 6,7% | ~3,02%-3,60% a.m. | R$ 1,2 bi | Menor carteira hoje, maior potencial marginal — Open Finance permite confirmar renda sem depender de convênio formal com o empregador |

*Nota: decomposição por segmento é inferência analítica sobre a distribuição atual de carteira (dados BCB) — a fonte original não decompõe o R$6,7bi por segmento explicitamente; declare como estimativa derivada, não como número primário da fonte.*

## O "oceano azul": consignado privado (CLT)

Apesar de responder por só 6,7% da carteira, o consignado privado é considerado pela indústria o maior vetor de crescimento futuro — o Brasil tem ~3x mais celetistas formais que servidores públicos. O entrave histórico é o modelo de convênio bilateral (acordo formal banco-empregador, auditoria, integração de RH). O Open Finance desintermedia parcialmente o empregador: confirmando renda via extrato bancário (salário recorrente), a instituição precifica e cobra com segurança quase equivalente ao desconto em folha tradicional. Prêmio de risco maior (3,02%-3,60% a.m.) reflete a possibilidade de demissão sem justa causa — em rescisão, até 35% das verbas rescisórias abatem o saldo devedor; o restante vira empréstimo pessoal comum, sem proteção de consignação. Efeito esperado: conversão de dívida de cheque especial/rotativo (130%-500% a.a.) para consignado privado.

## Panorama competitivo

- **Incumbentes (Caixa, Banco do Brasil, Itaú, Bradesco, Santander):** funding barato via base de depósitos, exclusividade institucional em folhas públicas — mas lentos na portabilidade por sistemas legados. Bradesco elevou consignado privado em ~43% a.a., atingindo ~R$6,7 bi (6,6% do mercado privado).
- **Bancos médios especializados (Daycoval, Banco Pan, BMG, Agibank):** modelo construído em torno de redes de correspondentes bancários. Daycoval reportou carteira de consignado varejo de R$15,7 bi (2T2024, +28,6% a.a.). Banco Mercantil atua como ITP via Open Finance mirando base sênior do INSS.
- **Fintechs/Credit-as-a-Service (meutudo, Celcoin):** maior beneficiário da quebra de assimetria de informação. Bancos digitais capturam 63% do share de chamadas de API receptoras, Nubank sozinho com 48%. "meutudo" oferece INSS a partir de 1,39% a.m. (abaixo do teto de 1,85%), liquidação em até 24h. Celcoin fornece infraestrutura (APIs, motor de risco, conexão eSocial, acesso a FIDCs) para que empregadores/fintechs escalem consignado privado sem construir plataforma bancária própria. Consignado originado por fintechs multiplicou por 9x em 2 anos.

## Estrutura de spread e teto regulatório

Diferente do crédito livre, o risco de inadimplência é estatisticamente irrelevante no consignado público/INSS (ocorre por óbito ou fraude pontual) — o spread é definido por custo administrativo (rede de correspondentes), custo de captação (Selic) e margem líquida, espremida quando o teto regulatório cai sem queda equivalente no custo de captação. Tetos 2025/2026: INSS 1,85% a.m. (empréstimo) / 2,46% a.m. (cartão RMC/RCC); Servidor público (MGI) 1,80% a.m. Setor privado é crédito livre (sem teto), média 3,00%+ a.m. — prêmio de risco por rescisão sem justa causa.

## Marco regulatório: Lei nº 14.431/2022

- Elevou a margem consignável para 45% do rendimento líquido mensal (INSS: 35% empréstimo/financiamento + 5% RMC cartão consignado + 5% RCC cartão de benefícios). Margem entra em regressão programada a partir de 2027 (-2%/ano até estabilizar em 30% em 2031).
- Estendeu consignado a beneficiários do BPC/LOAS e Bolsa Família — STF declarou a norma constitucional em set/2023 (argumento: negar acesso ao crédito formal mais barato empurraria o beneficiário ao mercado paralelo/agiota, mais danoso).
- Programa Crédito do Trabalhador (MP 1.292/2025): desconto de até 35% em folha para CLT com fricção reduzida; autoriza uso de até 10% do saldo de FGTS e da multa rescisória (40%) como colateral secundário do consignado privado — aproxima a curva de juros do privado à do público no longo prazo.

## Marco regulatório: portabilidade de crédito integrada ao Open Finance (2025/2026)

Resolução CMN nº 5.265/2025 + Resolução Conjunta nº 15/2025 (28/nov/2025) trouxeram a portabilidade de crédito para dentro do Open Finance:

- SLA de liquidação interbancária cai de 5 para 3 dias úteis para portabilidade via trilha digital do Open Finance.
- Instituição Proponente identifica o cliente e obtém consentimento digital via API — cliente não precisa mais interagir presencialmente com a Instituição Credora Original.
- Proibição de múltiplos processos de portabilidade concorrentes sobre o mesmo contrato.
- Rollout faseado: crédito pessoal sem garantia a partir de fev/2026; consignado de servidores públicos federais em teste a partir de ago/2026, lançamento irrestrito nov/2026; INSS e privado depois.

Efeito estratégico esperado: o cliente adimplente com contrato antigo em taxa alta ganha capacidade real de portar para o melhor preço do mercado quase instantaneamente — força a instituição credora original a rodar algoritmos de retenção proativa (reprecificação da base cativa) em vez de contar com a inércia bancária como vantagem competitiva.

## Lacunas conhecidas

- A decomposição do R$6,7 bi por segmento (servidor público/INSS/privado) é inferência analítica sobre dados de distribuição de carteira — a fonte primária (Strategy&/PwC) não publica essa quebra explicitamente.
- Não há dado de conversão realizada (quanto do R$6,7 bi projetado já se materializou) — é projeção até 2026, não resultado fechado.
- Efeito prático da portabilidade de consignado no Open Finance ainda não medido — rollout de servidores públicos só começa em ago/2026 (teste) e INSS/privado depois, fora da janela coberta por este relatório.
