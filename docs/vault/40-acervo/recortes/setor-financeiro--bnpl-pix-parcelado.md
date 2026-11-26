---
tipo: "recorte"
tags: ["acervo/recorte"]
dossie: "setor-financeiro"
slice: "bnpl-pix-parcelado"
arquivo: "bnpl-pix-parcelado.md"
ordinal: 2
---
# bnpl-pix-parcelado

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/dossiers/setor-financeiro/INDEX.md / bnpl-pix-parcelado.md`.
> Não edite esta nota — edite a fonte e regenere.

**Recorte** do dossiê [[setor-financeiro]] · arquivo `bnpl-pix-parcelado.md` · [[recorte|o que é um recorte]]

Fontes:

- Fitch Ratings
- Global Payments Report 2026
- dados operacionais Pagaleve/Ume/Koin
- Banco Central do Brasil (SPI/Fórum Pix)

## Lido por

- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] — Os 2 modelos de parceria de BNPL/Pix Parcelado no varejo (fintechs B2B2C com casos nomeados — Pagaleve, Ume, Koin — vs. bancário direto), estrutura de risco/funding, e a janela de oportunidade regulatória antes do Pix Garantido (2026/2027) padronizar o mercado. Use ao avaliar um parceiro de crédito/pagamento no ponto de venda — e, fora do ponto de venda, como a comparação mais concreta do acervo entre **distribuir por fintech B2B2C ou construir direto no banco**: a estrutura de risco e funding e o custo de cada rota valem para qualquer produto embarcado em jornada de terceiro, declarando a transposição como premissa.

## Conteúdo

# Setor Financeiro — BNPL e Pix Parcelado: Modelos de Parceria no Varejo

<!-- Audience: especialista-em-parcerias-e-ecossistema. Dados verificáveis com data/fonte;
     o que não estiver aqui deve ser declarado como premissa — nunca inventado como fato. -->

## Contexto: o Pix como trilho de crédito

O Pix movimentou R$ 35,36 tri em 2025 (+33,6% a.a.), 170M+ pessoas físicas (~80% da população), 42% do valor do e-commerce brasileiro e 34% dos pagamentos presenciais. Dentro desse volume, o crédito parcelado atrelado ao Pix ("Pix Parcelado"/BNPL) saltou de R$1,7 tri para R$2,4 tri em um ano. Aceitação do BNPL no e-commerce: 30,5% (jul/2023) → 42,4% (mai/2024). Racional: ~90M de brasileiros têm limite de cartão insuficiente para compras de médio/alto valor; o BNPL no checkout destrava esse consumo sem tocar o limite do cartão.

**Impacto mensurado no varejo:** ticket médio +20% a +35% quando BNPL via Pix está disponível no checkout; conversão geral +15% a +25%. Custo de fraude evitado: fraude no cartão parcelado consome em média 1,9% da receita de vendas — ao contratar uma fintech de BNPL, o lojista terceiriza 100% do risco de crédito e de chargeback, recebendo como se fosse uma venda à vista (liquidação D+1).

## Os dois modelos de parceria

### Modelo 1 — Fintechs especializadas (B2B2C / Credit-as-a-Service)

Integração nativa via API no checkout do lojista. A fintech assume 100% do risco de crédito e de fraude; o lojista recebe D+1 e paga um MDR contratual. Casos:

- **Pagaleve** — avaliação ~R$1bi; 10.000+ lojas parceiras, 5M+ consumidores. Produto âncora: parcelamento quinzenal 1+3 sem juros. Monetização via MDR do lojista; consumidor em atraso paga tarifa de conveniência nominal (não composta) — ex.: R$67 de tarifa para compra até R$99,99. Receita anualizada projetada R$500M até fim de 2026, 75% de clientes recorrentes. Taxa de aprovação ~70% com default de apenas 2% (underwriting proprietário por IA/dados alternativos).
- **Ume** — modelo de Credit-as-a-Service/embedded finance puro: fornece a arquitetura tecnológica, licenças, motor de risco por IA e cobrança para que o próprio varejista opere seu "crediário digital" via Pix — o varejista escolhe internalizar 100% do risco (captura toda a margem) ou usar funding via FIDC orquestrado pela Ume (protege balanço). GMV anualizado projetado R$2,3bi (fim de 2026), 4.600+ lojas. Aprova em média 30% mais crédito que concorrentes tradicionais; 42% da base é desbancarizada/negativada nos birôs tradicionais.
- **Koin** (Grupo Decolar, pioneira do BNPL no Brasil via boleto parcelado desde 2019) — gateway puro, blindagem 100% contra fraude/inadimplência, D+1. Foco em ticket alto (turismo, eletrônicos, mobiliário) com planos de até 24 parcelas. Conversão +20%, alcance de público +75% reportado pelos lojistas parceiros.

### Modelo 2 — Bancário tradicional ("Pix no Crédito")

Bancos (Itaú, BB, Santander, Bradesco, Nubank, Inter) oferecem financiamento da transferência Pix diretamente no app do pagador, usando limite de cartão/crédito pessoal pré-aprovado — sem qualquer integração com o lojista. Para o banco: CAC ~zero, underwriting mínimo (limite já aprovado), monetiza uma transferência que o mercado trata como gratuita. Para o lojista: operação invisível, recebe à vista sem MDR adicional. Para o consumidor: juros desde a 1ª parcela + IOF, CET tipicamente maior que o BNPL fintech, e exclui quem não tem limite/relacionamento bancário prévio (desbancarizados).

| Variável | Fintechs (BNPL integrado) | Bancário ("Pix no Crédito") |
|---|---|---|
| Integração no varejo | Nativa (API/PDV) | Nenhuma — isolado no app do banco |
| Funding | FIDCs / capital de risco próprio | Limite de cartão/crédito pessoal preexistente |
| Avaliação de risco | Tempo real, dados comportamentais/alternativos | Estática, score tradicional |
| Quem assume inadimplência | Fintech (100%) | Banco emissor |
| Quem assume fraude/chargeback | Fintech (100%) | Não se aplica (Pix à vista elimina chargeback de cartão) |
| Público-alvo | Amplo, inclui desbancarizados | Restrito a quem já tem crédito aprovado |

## Estrutura de risco e funding (por que o modelo fintech escala)

Underwriting em <3s no checkout via IA/ML sobre dados não tradicionais (navegação, biometria comportamental, dispositivo, geolocalização, contexto da compra) + Open Finance (quando consentido, acesso ao histórico de movimentação/capacidade de pagamento). Disciplina de cobrança via tarifa nominal escalonada (não juros compostos) + bloqueio de CPF na rede de lojas parceiras até regularização — evita a espiral de superendividamento do rotativo de cartão. Fragilidade estrutural: fintechs não têm depósito à vista como funding — dependem de FIDCs (mercado de capitais). Selic alta encarece o custo de captação do FIDC, pressionando a fintech a repassar via MDR maior, juros ao consumidor, ou aperto no algoritmo de aprovação.

## Marco regulatório: o veto ao nome "Pix Parcelado" e a distinção Automático vs. Garantido

Dez/2025 (Fórum Pix): o Banco Central desistiu de regulamentar um protocolo próprio de "Pix Parcelado" e **proibiu o uso comercial do termo** por soluções privadas — para proteger a marca Pix como serviço estatal gratuito e não associá-la a juros/IOF de crédito privado. Instituições foram forçadas a renomear ("Pix no Crédito", "Parcele no Pix", etc.).

Dois protocolos oficiais distintos, frequentemente confundidos com o BNPL privado:

- **Pix Automático** (já em operação, 2025): modernização do débito automático para cobranças recorrentes (assinaturas, mensalidades, contas). Funciona por mandato/consentimento prévio com teto e periodicidade fixados pelo cliente. Não é operação de crédito — só debita se houver saldo; gratuito para PF.
- **Pix Garantido** (em desenvolvimento, previsão 2026/2027): o verdadeiro concorrente estrutural do cartão de crédito. O banco do pagador avaliza a transação no protocolo do BCB; se não houver saldo no vencimento, o banco é compelido a liquidar ao lojista e a falta de saldo vira crédito (rotativo/limite) para o consumidor perante seu próprio banco — unindo a segurança do BCB à eliminação de intermediários que hoje só as fintechs de BNPL oferecem.

Isso é uma janela de oportunidade com prazo: o modelo fintech B2B2C tem vantagem competitiva enquanto o Pix Garantido não amadurece — a partir de 2026/2027 a infraestrutura estatal pode padronizar o que hoje é fragmentado entre dezenas de players privados.

## Lacunas conhecidas

- Não há dado de participação de mercado (market share) entre os players fintech (Pagaleve, Ume, Koin) nem entre modelo fintech vs. modelo bancário — apenas métricas absolutas por empresa.
- Calendário exato do Pix Garantido (regras, prazo de obrigatoriedade, quem arca com o custo de crédito assumido pelo banco) ainda não divulgado — tratado aqui como direção declarada, não como especificação fechada.
