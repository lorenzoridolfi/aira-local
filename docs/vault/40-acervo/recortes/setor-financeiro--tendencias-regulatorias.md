---
tipo: "recorte"
tags: ["acervo/recorte"]
dossie: "setor-financeiro"
slice: "tendencias-regulatorias"
arquivo: "tendencias-regulatorias.md"
ordinal: 23
---
# tendencias-regulatorias

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/dossiers/setor-financeiro/INDEX.md / tendencias-regulatorias.md`.
> Não edite esta nota — edite a fonte e regenere.

**Recorte** do dossiê [[setor-financeiro]] · arquivo `tendencias-regulatorias.md` · [[recorte|o que é um recorte]]

Fontes:

- O Novo Paradigma Regulatório do Setor Financeiro 2026 — síntese a partir de Resoluções BCB 519
- 520 e 521/2025
- Resolução Conjunta BCB nº 16/2025 (BaaS)
- Regulamento MiCA (UE)
- GENIUS Act e FIT21 (EUA)
- EU AI Act
- PL 2338/2023
- Nota Técnica ANPD nº 12/2025

## Lido por

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] — Tendências setoriais sob lente STEEPL (2026): para onde o setor caminha, não onde está hoje. Abra quando o desafio for sobre TIMING, horizonte além de 18 meses, ou se um conceito surfa ou ignora uma força estrutural em curso — nesses casos vale mais que a segunda âncora de panorama, e o orçamento de aberturas é curto.
- [[expert-em-tecnologia|Expert em Tecnologia]] — Obrigações que condicionam a adoção técnica: EU AI Act (credit scoring como alto risco, ago/2026), PL 2338/2023, vedação a modelos "caixa-preta" (ANPD). Use para checar se uma capacidade técnica tem caminho de conformidade, não só maturidade.
- [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]] — Institucionalização de criptoativos (VASPs, Res. BCB 519/520/521), governança de IA (EU AI Act, PL 2338/2023, responsabilidade civil objetiva), RegTech 3.0. Restrições vinculantes emergentes com data de entrada em vigor — use para classificar o que já é inegociável e o que ainda é discricionário.

## Conteúdo

# Setor Financeiro — Tendências Regulatórias (Lente STEEPL: Legal)

<!-- Dados verificáveis com data/fonte; o que não estiver aqui deve ser declarado como premissa. -->

## Open Finance atinge maturidade

Brasil (5 anos de Open Finance): 103 milhões de autorizações ativas, ~68 milhões de contas, ~2,3 bilhões de chamadas de API/semana, >R$ 31 bi em crédito estruturado a partir de dados compartilhados. Próximo vetor de ruptura: **portabilidade de crédito** integrada ao Open Finance — testes em agosto/2026, lançamento público para consignado do setor público federal em novembro/2026. Isso pulveriza o monopólio histórico de informação dos bancos incumbentes sobre o comportamento do correntista.

- **BaaS regulado:** Resolução Conjunta BCB nº 16/2025 divide a cadeia em Prestadora (banco/IP licenciado, responsável integral por compliance/PLD-FT/KYC — não pode subcontratar essencial) e Tomadora (empresa que oferta a interface). Regime de transição até 31/12/2026.
- **Choque tecnológico:** core banking legado não foi projetado para o volume síncrono/assíncrono do Open Finance — timeouts, falhas de refresh token, indisponibilidade intermitente de APIs. Camadas de microsserviços "paliativas" aumentam OPEX de compliance técnico.
- **UE — PSD3/PSR e FiDA:** framework de Acesso a Dados Financeiros (FiDA) expande o escopo de Open Banking para poupança, investimentos, seguros, hipotecas e previdência. Exige Permission Dashboards (gestão/revogação de consentimento em tempo real). Debate político em curso sobre exclusão de Big Techs não-europeias do acesso a dados regulados (soberania digital).

## Institucionalização de criptoativos e Web3

**Brasil (Resoluções BCB 519, 520 e 521/2025, em vigor desde 2 fev. 2026):** exchanges/custodiantes passam a ser VASPs formais (SPSAVs), com autorização prévia do BCB obrigatória.

- Segregação patrimonial obrigatória (Res. 520) — proíbe misturar ativos de clientes com patrimônio próprio (resposta direta ao colapso da FTX, 2022).
- Enquadramento prudencial: segmento S4 bancário, capital mínimo entre R$ 10,8 mi e R$ 37 mi conforme risco — pressiona liquidez de players pequenos, acelera M&A.
- Travel Rule universalizada para transferências de ativos virtuais, incluindo carteiras privadas (self-hosted wallets).
- Stablecoins (USDT/USDC) tratadas como operação de câmbio (Res. 521) — teto de US$ 100 mil para contrapartes não autorizadas.
- A partir de out. 2026, exchanges estrangeiras sem CNPJ/sede local ficam proibidas de operar com contrapartes brasileiras autorizadas.

**UE — MiCA:** transição/grandfathering para CASPs (Provedores de Serviços de Criptoativos) expira em 1º jul. 2026 — sem autorização MiCA, perde-se o passaporte europeu. Fundos próprios mínimos: €50k (execução de ordens), €125k (custódia), €150k (plataformas de negociação). Efeito observado: migração do foco institucional de especulação de preço para resiliência operacional (reforçado pelo DORA — Digital Operational Resilience Act).

**EUA:** FIT21 (2024) resolveu a disputa de jurisdição SEC/CFTC via teste objetivo de descentralização (emissor com <20% de controle = "commodity digital", sob CFTC). **GENIUS Act (jul. 2025):** primeiro marco federal para stablecoins de pagamento — lastro 1:1 obrigatório (majoritariamente T-Bills <93 dias, auditoria mensal), proibição de pagar juros ao detentor (interest-ban), emissão restrita a "Permitted Payment Stablecoin Issuers". Efeito geopolítico: obriga emissores a reter volumes bilionários de dívida pública americana — mecanismo indireto de absorção de dívida e reforço da hegemonia do dólar digital.

## Governança de Inteligência Artificial: da ética à obrigação legal

**EU AI Act:** prazo operacional crítico em 2 ago. 2026 — credit scoring, triagem algorítmica e negação de crédito/seguro são classificados como "alto risco". Exige governança de dados de treino, Avaliação de Impacto sobre Direitos Fundamentais (FRIA, além da DPIA/GDPR) e supervisão humana efetiva. Multas: 3%-7% do faturamento global anual ou até €35 milhões.

**Brasil — PL 2338/2023:** credit scoring, biometria e decisões de acesso a serviços essenciais classificados como alto risco. Consagra o direito à explicação (XAI). Artigo 27: responsabilidade civil objetiva do fornecedor/operador de IA — dispensa prova de culpa; se o algoritmo bancário erra e causa dano, o banco responde.

**ANPD — Nota Técnica nº 12/2025:** veda modelos "caixa-preta" (art. 20 LGPD, direito a revisão de decisão automatizada). Alerta específico sobre "Shadow AI"/"AI Sprawl" — uso não autorizado de LLMs públicos por funcionários para sumarizar dados sensíveis, gerando risco de vazamento e violação de transferência internacional de dados. Governança recomendada: ISO 42001 (gestão de IA) e ISO 27090 (segurança da informação para IA) — seguradoras de risco cibernético já exigem conformidade como pré-condição de "segurabilidade".

## RegTech 3.0: IA agêntica no combate a crimes financeiros

Transição do "Compliance Tech" (motores de regra estática, alto volume de falsos positivos) para IA Agêntica sobre bases de dados vetoriais/grafos — mapeamento semântico de redes de lavagem em camadas (layering), redação autônoma de SARs/STRs. Resultados reportados: redução de falsos positivos >75%, economia operacional ~60%. Mitigação de risco de auditabilidade: metadados imutáveis (selo criptográfico) em cada decisão do agente.

**MED 2.0 (fev. 2026, BCB):** mecanismo de devolução para fraude via Pix com "bloqueio em cascata" — rastreia e congela automaticamente até a 3ª/4ª camada de contas de destino de recursos fracionados, sem necessidade de intervenção humana. Exige de todo PSP integração de API robusta para executar o bloqueio no exíguo tempo de liquidação instantânea (24/7/365).

Deep-dive: `fraude-autenticacao-open-finance.md` — detalhe completo do MED 2.0 (Res. BCB 493/2025, rastreio de até 5 camadas via DICT, SLAs, liability shift) e da economia da fraude no setor.

## Lacunas conhecidas

- Datas de entrada em vigor (portabilidade de crédito ago./nov. 2026, MiCA jul. 2026, EU AI Act ago. 2026) refletem o cronograma vigente à data da fonte — sujeitas a adiamento regulatório, prática comum em ambos os blocos; verificar calendário atualizado do BCB/CVM/Comissão Europeia antes de qualquer compromisso datado.
- O debate FiDA sobre exclusão de Big Techs não-europeias estava em aberto na fonte — não há decisão final registrada.
- Não há dado quantitativo sobre o volume de Shadow AI detectado no setor financeiro brasileiro — o risco é qualitativo/regulatório, não mensurado.
