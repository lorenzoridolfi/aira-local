---
tipo: "recorte"
tags: ["acervo/recorte"]
dossie: "setor-financeiro"
slice: "baas-embedded-finance-provedores"
arquivo: "baas-embedded-finance-provedores.md"
ordinal: 1
---
# baas-embedded-finance-provedores

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/dossiers/setor-financeiro/INDEX.md / baas-embedded-finance-provedores.md`.
> Não edite esta nota — edite a fonte e regenere.

**Recorte** do dossiê [[setor-financeiro]] · arquivo `baas-embedded-finance-provedores.md` · [[recorte|o que é um recorte]]

Fontes:

- Resolução Conjunta nº 16/2025 (BCB/CMN)
- relatórios corporativos Celcoin/QI Tech/Dock/Matera/FitBank/Omie

## Lido por

- [[especialista-em-parcerias-e-ecossistema|Especialista em Parcerias & Ecossistema]] — Mapa de provedores de BaaS, casos de embedded finance em ERPs verticais, mecânica de revenue share, e as regras estruturais da Res. Conjunta 16/2025 (fim de contas-bolsão, responsabilidade indivisível). Use para desenhar ou avaliar qualquer parceria de infraestrutura financeira embarcada.

## Conteúdo

# Setor Financeiro — BaaS e Embedded Finance: Provedores, Casos e Monetização

<!-- Audience: especialista-em-parcerias-e-ecossistema. Dados verificáveis com data/fonte;
     o que não estiver aqui deve ser declarado como premissa — nunca inventado como fato.
     Complementa `white-spaces-e-tensoes.md` (que já cita a Res. Conjunta 16/2025 na tensão
     "BaaS: conformidade eleva barreiras") com o mapa de provedores, os casos de ERP embarcado
     (distintos dos casos Magalu/Carrefour/Vivo já em `pme-mercado-2026.md`) e a mecânica de
     revenue share. -->

## Mapa de provedores de BaaS (2026)

| Provedor | Licença própria | Especialização | Diferencial |
|---|---|---|---|
| Celcoin | Sim (instituição regulada BCB) | Full-stack (contas, cartões, crédito, Open Finance) | Processa >R$30bi/mês; caminho de migração para Core Banking sem ruptura; automação de CADOCs/CCS/COSIF |
| QI Tech | Sim (SCD) | BaaS + Lending as a Service | R$170bi sob gestão, R$494bi via Pix, R$107bi em crédito emitido; motor antifraude nativo (biometria, liveness) |
| Dock | Sim (Instituição de Pagamento) | Processamento de cartões, white-label | Avaliação >US$1,5bi; opera Brasil/México/Chile/Colômbia; sem rota nativa a Core Banking |
| Matera | Infraestrutura própria/parceiros | "Incubadora" de fintech | Portabilidade: cliente leva a arquitetura ao conseguir licença própria |
| FitBank | Sim (IP) | Tesouraria digital B2B | Penetração forte em ERPs; capital do J.P. Morgan |
| iugu | Sim (IP) | Cobrança recorrente e split de pagamentos | Foco em marketplaces multiparte (contas mestras/subcontas) |
| Swap (Corpway) | Sim (IP) | Benefícios corporativos/expense management | Mercado transacional ~R$650bi no segmento |
| CDC (Endofinance) | Sim (SCD) | Pix, cartões, sub-adquirência, lending | Go-to-market em semanas; nichos de compliance rígido (contabilidade, entretenimento) |
| Azify | Não (infratech pura) | Compliance interbancário, cashback multi-moeda | Foco em developer experience; não detém licença, depende de banco/financeira subjacente |
| BTG Pactual | Sim (banco múltiplo) | Serviços transacionais corporativos, ITP | Conecta balanço de banco de investimento a APIs de alto volume |

## Casos de embedded finance em ERPs (distintos dos casos de varejo já registrados)

- **Omie (Omie.Cash):** ~200 mil PMEs na base. Via FitBank, absorveu o internet banking do cliente (conta de pagamento + boleto automático). Estruturou FIDC próprio (R$75M injetados, meta R$200M até 2027, orquestrado pelo Banco BV, administrado pela QI Tech) para antecipar faturas dos próprios clientes de software — Omie é cotista júnior (absorve perda de 1ª linha) para atrair capital sênior. Vantagem: acesso em tempo real a todo o histórico de faturamento/estoque/pagamento do cliente elimina a assimetria de informação que trava o crédito bancário tradicional. Pediu licença de ITP ao BCB para centralizar o portfólio via Open Finance.
- **Bling (Locaweb):** conta digital integrada + crédito rotativo ("cheque especial" para PME) via parceiros.
- **Conta Azul:** distribuição de serviços financeiros via sinergia com escritórios de contabilidade parceiros.

## Fintechização de nichos verticais (exemplos de modelo de parceria)

- **Almah Condos** (sobre QI Tech): liquidação de cobrança condominial, elimina boleto/ficheiro manual.
- **SMR Médica** (sobre CDC/Endofinance): gestão financeira/fiscal de consultórios médicos, pagamento fiscal + fatura via Pix.
- **Meep e WavPay:** orquestração financeira para bares/eventos/estádios (>R$2,1bi/ano na Meep); WavPay faz split instantâneo de cachês/produtores/prestadores, antecipação de bilheteira.
- **GregPay:** sub-adquirência para marketplaces multilaterais (múltiplos credores de uma única fatura).

## Mecânica de monetização (revenue share) — os 4 pilares

1. **Interchange fee (cartões):** split típico ~70% para a plataforma SaaS/tomadora, ~30% para o provedor BaaS (que cobre infraestrutura, compliance, custo de bandeira).
2. **Rendimento sobre float:** saldo parado em contas é aplicado (referenciado à Selic/CDI); repasse ao parceiro proporcional ao volume médio depositado por seus clientes — margem próxima de 100% para o SaaS, sem custo operacional adicional.
3. **Net Interest Margin / Lending as a Service:** dois modelos — (a) SaaS como originador passivo (origination fee simples, sem risco); (b) SaaS estrutura seu próprio veículo de crédito (FIDC, como a Omie) e retém o spread completo, pagando apenas tarifas de administração/emissão ao parceiro com licença (SCD).
4. **Tarifas transacionais (Pix/boleto/split):** modelo de markup por chamada de API/liquidação, tipicamente cobrado como centavos por transação ou percentual sobre o valor do split (ex.: ~1,5% sobre valor repassado por parceiro em plataforma multissided).

## Marco regulatório: Resolução Conjunta nº 16/2025 (BCB/CMN, 28/nov/2025)

Prazo de adequação até 31/dez/2026. Quatro mudanças estruturais:

1. **Fim das "contas-bolsão":** proibido concentrar fundos de terceiros sob uma única conta-mestra com subcontas geridas internamente pela empresa tomadora (fora do olhar do banco). Todo fundo precisa corresponder a titular individual, identificado (KYC) nos registros da própria instituição licenciada — resposta a casos de uso indevido para lavagem de dinheiro documentados no mercado.
2. **Responsabilidade indivisível da Instituição Prestadora:** contratos não podem transferir para a Tomadora a responsabilidade regulatória por falhas de PLD/FT/KYC — a licença respondendo perante o BCB é sempre da Prestadora, mesmo que a Tomadora tenha operado a interface. Isso já vinha sendo citado em `white-spaces-e-tensoes.md` como causa do encarecimento/consolidação do setor.
3. **Transparência obrigatória (Art. 14):** proibido esconder do consumidor qual instituição licenciada custodia os fundos — nome da Prestadora deve aparecer em comprovantes, no Pix e nos termos de adesão, mesmo mantendo o branding white-label. Vedado usar "Banco"/"Bank" no nome de quem não tem licença bancária.
4. **Acesso ao SCR restrito à Prestadora + prestador único por tipologia:** só a instituição com licença original pode consultar o Sistema de Informações de Crédito; a Tomadora não pode mais capturar esses dados diretamente. Uma mesma empresa tomadora não pode fragmentar seu portfólio transacional entre múltiplos parceiros BaaS na mesma tipologia de produto (evita arbitragem regulatória).

Efeito líquido: eleva o custo de operar como Prestadora, acelera consolidação/M&A (só grandes players como Celcoin, QI Tech, FitBank absorvem o custo de compliance amplificado), mas fecha a brecha que hoje permite a operação de "pseudo-bancos" sem supervisão direta.

## Lacunas conhecidas

- Os percentuais de revenue share (ex.: 70/30 no interchange) são práticas de mercado reportadas pela fonte, não tabela pública/regulatória — variam por contrato e poder de barganha de cada parceria.
- Casos de uso indevido de contas-bolsão citados na fonte original (nomes de operações de investigação) não foram verificados de forma independente nesta ingestão — tratar como contexto motivador da norma, não como fato processual verificado.
- Não há dado de market share entre os provedores de BaaS listados — apenas métricas operacionais absolutas por empresa.
