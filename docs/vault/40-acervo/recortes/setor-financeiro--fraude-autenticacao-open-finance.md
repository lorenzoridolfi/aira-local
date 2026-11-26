---
tipo: "recorte"
tags: ["acervo/recorte"]
dossie: "setor-financeiro"
slice: "fraude-autenticacao-open-finance"
arquivo: "fraude-autenticacao-open-finance.md"
ordinal: 10
---
# fraude-autenticacao-open-finance

> [!info] Gerado em 2026-09-21 por `_scripts/gerar-acervo.py` a partir de `library/knowledge/dossiers/setor-financeiro/INDEX.md / fraude-autenticacao-open-finance.md`.
> Não edite esta nota — edite a fonte e regenere.

**Recorte** do dossiê [[setor-financeiro]] · arquivo `fraude-autenticacao-open-finance.md` · [[recorte|o que é um recorte]]

Fontes:

- Banco Central do Brasil (dados de incidentes 1S2026)
- FGC/BCB (literacia financeira)
- ClearSale/Equifax BoaVista
- LexisNexis Risk Solutions (True Cost of Fraud)
- BioCatch
- Res. CNSP nº 429/2021 (SPOC)
- Res. Conjunta nº 6/2023
- Instrução Normativa BCB nº 512/2023
- Res. BCB nº 493/2025 (MED 2.0)

## Lido por

- [[especialista-de-setor-financeiro|Especialista de Setor Financeiro]] — Economia da fraude, perfil real da vítima, mecânica de JSR/FIDO2 e Pix Automático, arquitetura SPOC do Open Insurance, e o MED 2.0. Use ao avaliar o risco de fraude ou a exigência de compliance de segurança de qualquer conceito que movimente dinheiro do cliente.
- [[expert-em-tecnologia|Expert em Tecnologia]] — Arquitetura técnica real de autenticação forte (JSR/FIDO2 em dois passos, limite de R$500/operação) e o ônus de integração de API que o MED 2.0 exige de todo PSP (rastreio em grafo via DICT). Use para ancorar o esforço de engenharia real por trás de qualquer conceito que toque autenticação ou antifraude.
- [[gestora-de-risco-e-compliance|Gestora de Risco e Compliance]] — Economia real da fraude (multiplicador True Cost of Fraud, liability shift), obrigações de compartilhamento de dados antifraude (Res. Conjunta 6/2023, Res. BCB 569/2026) e o SLA regulatório do MED 2.0 (30min/72h/96h). Use como base factual de qual exposição a fraude já é regulatoriamente inegociável, não apenas discricionária.

## Conteúdo

# Setor Financeiro — Fraude, Autenticação Forte e a Economia da Segurança no Open Finance/Open Insurance

<!-- Audience: especialista-de-setor-financeiro, expert-em-tecnologia,
     gestora-de-risco-e-compliance. Dados verificáveis com data/fonte; o que não estiver aqui deve
     ser declarado como premissa — nunca inventado como fato. Complementa `estrutura-e-regulacao.md`
     (que já cobre JSR/FIDO2 e volume de ITP em alto nível) e `tendencias-regulatorias.md` (que já
     cita MED 2.0 em uma linha) — este arquivo aprofunda a mecânica de segurança, a economia da
     fraude e a arquitetura institucional do Open Insurance (SPOC). -->

## A escala da ameaça (2026)

BCB registrou 33 incidentes críticos de segurança nos primeiros 5 meses de 2026 (25 ligados a fraude estrutural) — quase a metade do total de 76 incidentes de todo o 2025, com aceleração visível (9 em fevereiro, triplicado em 3 meses). Fraudes com comprometimento de infraestrutura tecnológica saltaram de 9 para 39 casos entre 2024-2025 (4x).

**Vulnerabilidades estruturais identificadas em >600 instituições supervisionadas:** ~50% operam APIs externas fora do ambiente regulado do Open Finance; 1/3 não tem inventário de APIs externas; 40% não fazem avaliação periódica de risco tecnológico dessas integrações; 2/3 não fazem teste de intrusão sobre elas. 44% mantêm sistemas legados obsoletos (13% com processos críticos rodando sobre eles). Shadow AI: 27% já usam IA em produção, mas <50% tem controle de risco específico e 75% não monitora qualidade dos dados de treino — auditoria cobriu apenas 15% dos casos.

**Consentimento como ponto de falha:** 14,1% de taxa de insucesso nas chamadas de API de gestão de consentimento do Open Finance (2024) — parcela relevante não é fricção de uso legítimo, mas ataques de força bruta, sequestro de sessão, roubo de token ou "consentimentos híbridos" via fluxos OAuth mal configurados/tokens de validade excessiva.

## Quem é a vítima (desmistificando o perfil de risco)

Achado contra-intuitivo: o perfil de maior risco de fraude digital não é o idoso/baixa renda tradicionalmente assumido, mas sim: homem (1,7% vs. 0,9% em e-commerce), renda >5 salários mínimos (maior ticket atrai spear phishing), centro urbano >1M habitantes (30% de incidência), Geração Z/Millennials (2,2% em Pix/vale — maior exposição digital). Baby Boomers seguem vulneráveis especificamente em crédito consignado/compras parceladas. 26% dos brasileiros relataram ter sido vítima de golpe em 2 anos (Serasa: até 51% já sofreram alguma exposição). ~50% das fraudes bancárias digitais vêm de Account Takeover via roubo físico do celular desbloqueado (BioCatch).

## A economia da fraude: "True Cost of Fraud"

E-commerce brasileiro: 2,3-2,8M tentativas de fraude/ano, R$3bi de exposição potencial, R$2,4bi bloqueados preventivamente (ClearSale/Equifax BoaVista). Ticket médio fraudulento (~R$1.058-1.072) quase o dobro do ticket legítimo (R$538,79). Categorias mais visadas: videogames/consoles (R$3.029 ticket fraudulento), smartphones (R$2.788-2.985), eletrodomésticos/TVs (R$2.701-2.754) — critério comum: alto valor + alta liquidez de revenda.

**Multiplicador real (LexisNexis):** cada R$1,00 perdido gera R$3,59 de custo total para a empresa (chargeback, jurídico, equipe de investigação, consultoria, exposição LGPD). No setor financeiro/seguros o multiplicador sobe para **R$4,49** (mais alto que o varejo, R$3,01) por causa da carga regulatória (ex.: obrigações do MED no Pix). Efeito colateral do combate à fraude: 78% das instituições reportam que a fricção antifraude prejudicou a satisfação, 76% admitem bloquear clientes legítimos — onboarding é o ponto de maior perda tanto para bancos (46%) quanto para varejo (44%).

## Autenticação forte: a Jornada Sem Redirecionamento (JSR) em detalhe

*(Ver `estrutura-e-regulacao.md` para o volume agregado de ITP puxado pela JSR — 7,4M para 64,5M transações/ano. Aqui: a mecânica de dois passos e os limites de segurança.)*

1. **Enrollment (vínculo único do dispositivo):** o usuário registra o celular uma vez junto à ITP e à instituição financeira, que arquiva sinais de risco/higiene daquele aparelho.
2. **Assinatura da transação:** pagamentos seguintes usam biometria local (Secure Enclave do celular) para assinar criptograficamente, sem sair do app da ITP — baseado no protocolo **FIDO2** (chave privada nunca sai do hardware, tornando inútil o phishing/keylogger clássico de senha).

Limites de segurança complementares (**Instrução Normativa BCB nº 512/2023**): transação via JSR limitada a **R$500 por operação**. As 33 ITPs homologadas devem manter certificação FAPI OpenID Provider e recertificação conjunta OpenID Foundation/FIDO Alliance.

## Pix Automático: as 5 garantias antifraude do design

1. **Limite de escudo máximo:** o cliente define um teto de cobrança na ativação; acima disso a transação falha automaticamente.
2. **Sigilo do limite:** o valor-teto definido pelo cliente é oculto até da empresa cobradora — ela só recebe a resposta binária sucesso/falha.
3. **Imutabilidade:** qualquer alteração de beneficiário ou teto exige cancelamento total + novo consentimento com nova autenticação forte (SCA), nunca edição do consentimento ativo.
4. **Cancelamento unilateral e imediato:** o cliente revoga direto no próprio banco, efetivo até 23h59 da véspera do próximo débito, sem precisar contatar a empresa cobradora.
5. **Filtro de idoneidade do cobrador:** só empresas com CNPJ regular há mais de 6 meses podem operar cobrança recorrente via Pix Automático. Timeout técnico de 40 segundos no SPI (mitigação de vulnerabilidade TOCTOU).

## Open Insurance: de SISS a SPOC — a arquitetura que impede desvio de capital

A SUSEP originalmente concebeu a figura da "Sociedade Iniciadora de Serviços de Seguro" (SISS), mas o desenho colidiu com a reserva legal de intermediação do corretor de seguros (Decreto 76/66). A **Resolução CNSP nº 429/2021** substituiu o conceito pela **SPOC (Sociedade Processadora de Ordem do Cliente)** — credenciada para iniciar consentimento, extrair dados e encaminhar endosso de apólice, aviso de sinistro e resgate de previdência/capitalização. Pioneiras credenciadas: CA2C, Open Power (2024).

**A trava de segurança central (Art. 3º, Res. CNSP 429/2021):** a SPOC é proibida por lei de reter ou transacionar prêmios/indenizações em sua própria conta — opera apenas como canal de dados. Consequência prática: um ataque cibernético a uma SPOC expõe dados cadastrais, mas **não permite desvio de capital**, porque a entidade tecnicamente não tem permissão para alterar destinatários de transferência.

## Combate colaborativo à fraude: Res. Conjunta nº 6/2023 e o fim dos silos

Antes de 2023, bancos guardavam dados de fraude isoladamente (medo reputacional/concorrencial) — permitindo que redes de "laranjas" (money mules) banidas de um banco migrassem livremente para outro no mesmo dia. A **Resolução Conjunta nº 6/2023** (BCB/CMN/CVM/SUSEP) obrigou o compartilhamento de relatórios de fraude comprovada/indícios fundados via hubs unificados (Quod, Fraude Data Hub do Serasa, base Rufra). Em 1S2026: >9M ocorrências reportadas (+10,26% a.a.), 85% envolvendo Pix, >40% originadas em engenharia social. Base legal: art. 11, alínea "g" da LGPD (finalidade preventiva dispensa consentimento prévio da vítima). **Res. BCB nº 569/2026** estendeu a obrigação de reporte a exchanges de cripto (até out/2026) e a casas de apostas ilegais ("bets", prazo dez/2026).

## MED 2.0: de congelamento de conta única a rastreio multicamada

*(Ver `tendencias-regulatorias.md` para a citação resumida — aqui o detalhe operacional completo.)*

MED 1.0 só congelava a **primeira** conta receptora — taxa de recuperação de apenas 8% (perdas acumuladas de R$29bi, 24M vítimas), pois criminosos pulverizavam os fundos em "contas ponte" em segundos. A **Res. BCB nº 493/2025** criou o **MED 2.0**: rastreio automático em grafo via DICT, congelando até **5 camadas** de contas derivadas em tempo real, com jornada 100% digital de contestação pelo app do próprio banco. SLAs: notificação em até 30 minutos, bloqueio cautelar em até 72h, resolução final em até 96h.

**Efeito colateral (falso positivo em B2B):** o bloqueio em cascata pode reter fundos legítimos de empresas terceiras que receberam pagamento de uma conta posteriormente identificada como parte da cadeia de lavagem — a norma exige que a instituição notifique rapidamente e ofereça canal de contestação para não sufocar a tesouraria de negócios legítimos.

**Liability shift:** com FIDO2/JSR e MED 2.0 em vigor, a responsabilidade por fraude desloca-se para quem falhar em adotar essas salvaguardas (ITP ou instituição) — deixa de bastar provar culpa da vítima (senha vazada/phishing) para se eximir de ressarcimento.

## Lacunas conhecidas

- Os números de incidentes críticos de 2026 (33 em 5 meses) são de divulgação em fórum setorial, não de relatório anual fechado do BCB — sujeitos a revisão.
- Multiplicador "True Cost of Fraud" (LexisNexis) é uma média consolidada da América Latina, não exclusiva do Brasil — usar como ordem de grandeza, não valor exato nacional.
- Não há dado de quantas SPOCs estão credenciadas além dos dois pioneiros citados (CA2C, Open Power) — o mercado de Open Insurance ainda está em fase inicial de adoção da figura.
