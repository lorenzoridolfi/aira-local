---
tipo: "recorte"
tags: ["acervo/recorte"]
dossie: "setor-financeiro"
slice: "tendencias-tecnologicas"
arquivo: "tendencias-tecnologicas.md"
ordinal: 25
---
# tendencias-tecnologicas

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/dossiers/setor-financeiro/INDEX.md / tendencias-tecnologicas.md`.
> Não edite esta nota — edite a fonte e regenere.

**Recorte** do dossiê [[setor-financeiro]] · arquivo `tendencias-tecnologicas.md` · [[recorte|o que é um recorte]]

Fontes:

- O Novo Paradigma Tecnológico e a Transformação Estrutural do Setor Financeiro — síntese a partir do Piloto Drex Fase 2 (BCB)
- relatórios McKinsey/Citi sobre RWA
- Pesquisa Febraban de Tecnologia Bancária 2025/2026
- padrões NIST de criptografia pós-quântica (ML-KEM
- ML-DSA)
- estudo EY/IIF

## Lido por

- [[arquiteto-de-dados-ia|Arquiteto de Dados e IA]] — Capacidades emergentes com maturidade e caso de uso declarados: Drex Fase 2 (contratos inteligentes, DvP), tokenização de RWA, IA agêntica em produção, riscos de cibersegurança pós-quântica. Use para ancorar que dado/API já existe hoje versus o que ainda é promessa de roadmap.
- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] — Tendências setoriais sob lente STEEPL (2026): para onde o setor caminha, não onde está hoje. Abra quando o desafio for sobre TIMING, horizonte além de 18 meses, ou se um conceito surfa ou ignora uma força estrutural em curso — nesses casos vale mais que a segunda âncora de panorama, e o orçamento de aberturas é curto.
- [[expert-em-tecnologia|Expert em Tecnologia]] — Capacidades emergentes com maturidade declarada: Drex Fase 2 (liquidação atômica), tokenização de RWA, IA agêntica em produção (88% dos bancos), criptografia pós-quântica. Use para separar capacidade demonstrável de promessa de roadmap.

## Conteúdo

# Setor Financeiro — Tendências Tecnológicas (Lente STEEPL: Technological)

<!-- Dados verificáveis com data/fonte; o que não estiver aqui deve ser declarado como premissa. -->

## CBDCs e dinheiro programável: o pivô do Drex

Globalmente, 134+ países (~98% do PIB mundial) exploram CBDCs, ante 35 jurisdições em maio/2020. Mas a trajetória de varejo puro perdeu força.

**Brasil — Drex:** BCB abandonou a CBDC de varejo. Motivo técnico-jurídico, não fracasso: a Fase 1 do piloto revelou incompatibilidade entre a replicação de livro-razão em DLT (necessária para consenso) e o sigilo bancário (LC 105/2001) + LGPD — bancos concorrentes poderiam inferir volumes/posições de liquidez uns dos outros.

Reposicionamento: Drex vira infraestrutura de atacado para **liquidação atômica de contratos inteligentes** (Delivery versus Payment — DvP simultâneo, elimina risco de contraparte). Fase 2 do piloto testa casos de uso concretos:

| Caso de teste | Consórcio | Aplicação |
| --- | --- | --- |
| Crédito colateralizado em CDB | BB, Bradesco, Itaú Unibanco | Bloqueio/desbloqueio automático de garantia |
| Imóveis | BB, Caixa, SFCoop | Liquidação simultânea de escritura + pagamento |
| Automóveis | B3, Banco BV, Santander | Troca de propriedade atômica |
| Agro (CVM) | TecBan, Mercado Bitcoin, XP-Visa | CPR tokenizada, rastreabilidade de safra |
| Descarbonização | Santander | Liquidez e anti-greenwashing em CBIO |
| Debêntures | B3, BTG Pactual, Santander | Fracionamento e liquidação instantânea no secundário |

Bancos comerciais passam de intermediários de reserva fracionária para gestores de "depósitos tokenizados" e nós validadores. Interoperabilidade planejada com Pix (ponta consumidora) e Open Finance (dados/autorização).

**Euro Digital (UE):** trajetória oposta — mantém varejo. Fase de Prontidão Técnica desde 1º nov. 2025 (26 meses, até 2028); testes piloto previstos para fim de 2027; emissão esperada em 2029, condicionada à aprovação legal do Parlamento Europeu (~meados de 2026). Motivação: soberania tecnológica frente a sistemas de pagamento e stablecoins não-europeias.

**Leitura estrutural:** jurisdições com pagamento instantâneo já consolidado (Pix) extraem pouco valor marginal de CBDC de varejo — capital técnico migra para tokenização de mercado de capitais.

## Tokenização de ativos reais (RWA)

Projeções globais divergem por metodologia: McKinsey estima >US$ 10 tri até fim da década; Citi projeta US$ 4-5 tri. Mercado americano de RWA cresceu 260% em 2025, >US$ 23 bi em valor total bloqueado — 58% crédito privado, 34% Treasuries tokenizados (BlackRock/Securitize, Franklin Templeton). Mercado estendido (incluindo stablecoins, ~US$ 224,9 bi) soma US$ 230 bi. Ethereum domina ~60% da infraestrutura técnica.

**Princípio estrutural:** tokenização não substitui o direito de propriedade tradicional — o token é dependente da estruturação jurídica prévia (SPE, FIDC, CRI/CRA). A tecnologia atua em representação criptográfica, custódia distribuída e fracionamento, não em substituição ao arcabouço legal.

**Brasil — vanguarda em agronegócio (~30% do PIB):** operações de tokenização já movimentaram ~R$ 2,9 bi (até jan. 2026). Marco regulatório: Res. CVM 88 e 135, Lei 14.478/2022 (Ativos Virtuais) — valores mobiliários sob CVM, ativos não financeiros/VASPs sob BCB/COAF. Emissões até R$ 15 mi têm isenção via crowdfunding.

Casos concretos: Coffee Coin (Minaçu) — 60 mil kg de café tokenizados, 1 token = 1kg custodiado; Nagro/Liqi — >90 CCBs tokenizadas, redução de até 35% no custo de capital vs. bancos; Agroman/BRX Finance — marketplaces secundários (Web 2.5) para CPR tokenizada, redução de custo operacional até 4%. Limite atual: baixa profundidade de mercado secundário — resolução depende da integração RWA + Drex atacadista para liquidez 24/7.

## IA generativa e agentes autônomos

Brasil: 88% dos bancos já usam IA generativa em esteiras operacionais (Febraban). Consolidação da **IA Agêntica** (2025-2026) — agentes que planejam e executam multi-etapas via API (ERP, CRM), não apenas respondem prompts.

- Tesouraria: ciclos completos de AP/AR e conciliação bancária automatizados (ex.: NextAge) — processos de dias reduzidos a minutos; potencial estimado de +15 p.p. em eficiência bancária.
- Risco/compliance: EY/IIF — 75% dos CROs expandem IA para fraude/crime financeiro, 72% para risco cibernético. Brasil: quase 7M tentativas de fraude no 1º semestre de 2025 (+30% a.a.). Modelos avaliam biometria comportamental, cadência de digitação, geolocalização e fingerprinting em tempo real.
- Crédito: uso de dados não convencionais (Open Finance) reportou aumentos de até 40% nas aprovações para minorias raciais e mulheres em experimentos setoriais (dado pontual, não generalizável sem verificação — ver Lacunas).
- Front-office: robo-advisors hiperpersonalizados (ex.: agente "Cris" da Zoop/iFood, B2B para restaurantes).
- **Risco estrutural:** alucinações (respostas com alta confiança e baixa veracidade); 80% dos CROs citam qualidade fragmentada de dados internos como maior obstáculo (EY). Resposta regulatória: Inteligência Artificial Explicável (XAI) e human-in-the-loop como liability shield — ver `tendencias-regulatorias.md` para o arcabouço legal (EU AI Act, PL 2338/2023).

Deep-dive: `ia-generativa-banca-2026.md` — detalhamento de investimento (orçamento de TI e IA, concentração em Tier 1), ROI por vertical (atendimento, crédito/cobrança, fraude, back-office) com casos nomeados (BIA/Bradesco, UPOPS/Itaú, BB Tecnologia e Serviços), e a bifurcação estratégica entre captura de eficiência (OPEX) e monetização direta (hiperpersonalização, BaaS, comércio agêntico).

## Riscos cibernéticos e a fronteira pós-quântica

**Ransomware em mutação:** táticas "EDR-killer" via BYOVD (Bring Your Own Vulnerable Driver) neutralizam telemetria de segurança antes do payload. Queda na taxa de pagamento de resgate (28% em 2025, Kaspersky) empurrou o modelo para "extorsão sem criptografia" — exfiltração pura de dados, ameaça de vazamento. Backup deixa de proteger contra este vetor; resposta arquitetural é Zero Trust (Res. BCB 4.893/2021, Febraban).

**Computação quântica — "Q-Day":** algoritmos de chave pública (RSA, ECC) que sustentam SWIFT e comércio eletrônico são teoricamente quebráveis por computadores quânticos tolerantes a falha — estimativa de maturidade no fim da década ou início de 2030 (alta incerteza de cronograma). Prática já ativa de espionagem: "harvest now, decrypt later" — interceptação e armazenamento de tráfego criptografado hoje para decodificação futura.

**Criptografia Pós-Quântica (PQC):** NIST padronizou ML-KEM (encapsulamento de chaves) e ML-DSA (assinaturas), baseados em lattice-based cryptography. Descoberta relevante em 2026: ransomware "Kyber" já usa ML-KEM1024 — mais como intimidação psicológica que necessidade técnica real (nenhum atacante tem poder quântico operacional ainda), mas demonstra a velocidade de adoção do cibercrime.

Brasil: Matera (fornecedora de infraestrutura de pagamentos) lançou plano de migração híbrida (criptografia clássica + PQC coexistindo) com meta de conclusão até 2029, antecipando o "Q-Day". Migração de todo o tráfego Pix/Open Finance para PQC exigirá expansão de banda e memória computacional (assinaturas ML-DSA são estruturalmente maiores que as clássicas).

## Lacunas conhecidas

- Projeções de mercado de RWA (US$ 4-5 tri vs. >US$ 10 tri até fim da década) divergem significativamente entre Citi e McKinsey — tratar como faixa, não ponto único.
- O dado de +40% em aprovação de crédito para minorias via IA é um resultado de "experimentos conduzidos no setor" sem identificação da instituição/metodologia na fonte — declarar como premissa de potencial, não como resultado consolidado de mercado.
- Cronograma do "Q-Day" tem incerteza reconhecida mesmo na fonte original (fim da década a 2030+) — qualquer plano de mitigação deve tratar a data como cenário, não como prazo determinístico.
- Não há dado local sobre volume de tráfego financeiro brasileiro já sujeito a "harvest now, decrypt later" — o risco é inferido por analogia global, não medido no Brasil.
