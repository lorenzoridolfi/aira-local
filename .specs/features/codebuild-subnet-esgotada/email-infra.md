# E-mail de solicitação à infraestrutura

> Gerado pela T2 da spec `codebuild-subnet-esgotada`. **Não enviado** — o envio é do
> solicitante. Todos os números vêm de medição na conta em 02/09/2026, não de estimativa.

---

**ASSUNTO:** [INFRA] Configuração + Novo recurso: subnets dos projetos CodeBuild (esgotamento de IP) — dev/AIRA-DEV — Urgência: alta

---

Olá, time de infraestrutura,

Abrindo esta solicitação formal para alteração de rede na conta **AIRA-DEV
(546494700342, us-east-1)**. O pipeline `API-PERSONAS` está falhando, e a causa é
esgotamento de endereços IP — não código nem buildspec.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
DADOS DA SOLICITAÇÃO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Solicitante:         Diogo Miranda — Squad AIRA
Data da solicitação: 02/09/2026
Tipo:                Configuração (vpcConfig do CodeBuild) + Novo recurso (2 subnets)
Conta / Região:      546494700342 (AIRA-DEV) / us-east-1
VPC:                 vpc-05944af3b3a064db7 (Aira-Plataform-Dev-vpc, 172.18.32.0/24)
Cost Center:         a estimar pela infra — o pedido não cria recurso pago

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
O PROBLEMA, COM O QUE FOI MEDIDO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Em 02/09/2026 um merge `develop → homolog` (commit 0aac04d3) disparou os pipelines de
aplicação em rajada:

  FRONTEND      13:43:50 → 13:46:48   SUCCEEDED
  API-APP       13:43:51 → 13:48:58   SUCCEEDED
  API-SQUAD     13:44:23 → 13:47:37   SUCCEEDED
  API-PERSONAS  13:44:27 → 13:44:39   FAILED  — INSUFFICIENT_SUBNET
  API-PERSONAS  13:45:26 → 13:45:27   FAILED  — INSUFFICIENT_SUBNET (retentativa)

Os três primeiros ainda rodavam nas duas tentativas do API-PERSONAS. Havia exatamente
3 endereços livres na subnet; três builds os tomaram; o quarto morreu em 0,6 s, antes
de baixar o fonte, com:

  CLIENT_ERROR / INSUFFICIENT_SUBNET — "The subnets have insufficient free addresses"

O API-PERSONAS não tem defeito — foi o último a chegar. Na próxima rajada o perdedor
pode ser qualquer um dos seis.

**Causa:** os 6 projetos CodeBuild de aplicação estão presos a uma ÚNICA subnet, que
eles ainda dividem com o runtime:

  vpcConfig.subnets = [ subnet-0d460c6b6a2e2a3b5 ]   # private1-1a, 172.18.32.32/28

Um /28 tem 16 endereços, 5 reservados pela AWS ⇒ 11 utilizáveis. Ocupação em
private1-1a: 4 ENIs de tarefa ECS + RDS + ElastiCache + Transit Gateway. Sobram 3 a 4,
e a folga oscila conforme as tarefas ECS rotacionam (medida em 3 às 13:45 e em 4 às
13:58 do mesmo dia). Pior: os 6 serviços ECS usam essa mesma subnet com
`maximumPercent = 200` — um rolling deploy dobra as tarefas e consome exatamente os
endereços que o build seguinte vai pedir.

**Estado atual das 4 subnets privadas (medido 02/09, 13:58):**

  subnet                                     CIDR              livres/utilizáveis   ocupação
  private1-1a  subnet-0d460c6b6a2e2a3b5      172.18.32.32/28        4/11           4 ECS, RDS, Redis, TGW  ← os 6 builds de app
  private2-1b  subnet-0f5d54dd7c3216183      172.18.32.48/28        8/11           2 ECS, TGW
  private3-1c  subnet-0d9e97a0a978638e5      172.18.32.64/28        0/11           8 Lambda, 2 VPC endpoints, CodeStar Connections
  private4-1d  subnet-0ac6546bedaf1e234      172.18.32.80/28        3/11           8 Lambda

**Segundo problema, ainda não sintomático:** `private3-1c` está com ZERO endereços
livres. Os 8 projetos `AIRA-*` que a usam operam hoje sobre os 3 endereços de
`private4-1d` — folga 3 para um pico possível de 8. É o mesmo defeito do API-PERSONAS,
esperando o primeiro disparo simultâneo.

**Não falta espaço de endereçamento.** A VPC é 172.18.32.0/24 (256 endereços) e as 7
subnets existentes são todas /28, ocupando apenas .0–.111. Estão livres
`172.18.32.112/28` e `172.18.32.128/25` — **144 endereços, 56% da VPC, sem uso.**

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
O QUE SE PEDE — DUAS PARTES
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

▸ PARTE 1 — PONTE IMEDIATA (custo zero, minutos)

Acrescentar `private2-1b` ao vpcConfig dos 6 projetos de aplicação, para que deixem de
depender de uma subnet só:

  aws codebuild update-project --name <PROJETO> \
    --vpc-config vpcId=vpc-05944af3b3a064db7,\
subnets=subnet-0d460c6b6a2e2a3b5,subnet-0f5d54dd7c3216183,\
securityGroupIds=sg-0c2ed840d25e399f1

  Projetos: API-PERSONAS, API-APP, API-AUTH, API-GATEWAY, API-SQUAD, FRONTEND

Isso leva o pool de ~4 para ~12 endereços e tira o API-PERSONAS do vermelho hoje. Não
resolve em definitivo: `private2-1b` também é subnet de tarefa ECS, então um rolling
deploy dos 6 serviços volta a comer a folga.

▸ PARTE 2 — ESTRUTURAL (custo adicional zero, reusa o NAT existente)

Criar duas subnets privadas DEDICADAS a CI, no espaço livre da VPC:

  Aira-Plataform-Dev-subnet-build1-us-east-1a   172.18.32.128/26   us-east-1a   59 utilizáveis
  Aira-Plataform-Dev-subnet-build2-us-east-1b   172.18.32.192/26   us-east-1b   59 utilizáveis

Com a mesma configuração de saída da `private1-1a` — replicar de
`rtb-022e770ed78020c5c` (Aira-Plataform-Dev-rtb-private1-us-east-1a):

  · 0.0.0.0/0            → nat-03f49dd18e2968e55  (NAT já existente, em subnet-009c029bab79ef8ae)
  · 172.19.0.0/24        → tgw-0ab4ce97a0fef0803
  · 172.21.0.0/24        → tgw-0ab4ce97a0fef0803
  · 172.22.8.0/24        → tgw-0ab4ce97a0fef0803
  · 172.22.10.0/24       → tgw-0ab4ce97a0fef0803
  · 10.212.21.0/24       → tgw-0ab4ce97a0fef0803
  · endpoint S3          → vpce-07f093c161287aa1e

  Security group: sg-0c2ed840d25e399f1 (o mesmo já usado pelos builds)

E repontar para elas os **14 projetos CodeBuild que têm vpcConfig**:

  Aplicação (6):  API-APP · API-AUTH · API-GATEWAY · API-PERSONAS · API-SQUAD · FRONTEND
  Lambda (8):     AIRA-EMBEDDING-EXTRACT · AIRA-EMBEDDING-INGESTION · AIRA-EMBEDDING-TRIGGER ·
                  AIRA-INTERVIEW-GENERATE · AIRA-INTERVIEW-ORCHESTRATION · AIRA-ORCHESTRATION ·
                  AIRA-PERSONA-GENERATE · AIRA-PERSONA-ORCHESTRATION

  Fora do pedido: AIRA-DEPS-LAYER e AIRA-PERSONA-DOMAIN-LAYER não têm vpcConfig e não
  consomem ENI — não devem ser alterados.

Resultado: 118 endereços exclusivos de CI, e o runtime (ECS, RDS, ElastiCache) deixa de
disputar endereço com o build. Nenhuma subnet existente é redimensionada, movida ou
removida; nenhum recurso de runtime é tocado.

Observação de custo: a Parte 2 reutiliza o NAT existente de propósito. Um NAT por AZ é a
prática recomendada pela AWS e melhoraria a resiliência, mas é decisão de custo de
vocês — não é necessária para resolver este problema.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
JUSTIFICATIVA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Técnica:
Seis pipelines disparam do mesmo evento (merge em `homolog`) e competem por 3–4
endereços numa /28 compartilhada com o runtime. O teto de builds simultâneos é a folga
da subnet, e ela é menor que o número de pipelines. O estouro não é acidente: é o
comportamento esperado do arranjo atual.

De negócio:
Enquanto isso durar, todo merge em `homolog` tem chance de deixar um serviço sem deploy,
sorteado pela ordem de chegada — e o sintoma (`INSUFFICIENT_SUBNET`, sem log de
compilação) leva quem investiga a procurar no buildspec, que está correto. Já custou uma
rodada de investigação hoje.

Impacto se não aprovado:
O deploy de `api-personas` em dev segue bloqueado, e os outros 5 pipelines seguem
sujeitos ao mesmo sorteio. Os 8 pipelines de lambda estão na mesma situação, com
`private3-1c` já em zero.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
URGÊNCIA E PRAZO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Urgência:       alta
Prazo desejado: Parte 1 nesta semana; Parte 2 na janela que couber no planejamento de vocês
Observações:    não há impacto em produção. O bloqueio é de entrega em dev/homolog.
                A Parte 1 é um comando por projeto e destrava hoje.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
CUSTO ESTIMADO
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Sem custo adicional. Subnet não é recurso cobrado, e a Parte 2 reutiliza o NAT Gateway
já existente (nat-03f49dd18e2968e55). Caso vocês optem por um NAT por AZ, aí sim há
custo — mas isso é acréscimo de escopo, não requisito deste pedido.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
COMO CONFERIR — ANTES E DEPOIS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

O repositório passou a ter um verificador que lê o vpcConfig real dos projetos, agrupa
por pool e mede a folga:

  pnpm ci:subnet-check          # ou: node scripts/dev/ci-subnet-headroom.mjs

Hoje ele sai 1 e reporta os dois pools abaixo do mínimo (folga 4 para 6 projetos de
aplicação; folga 3 para 8 de lambda, com private3-1c em zero). Depois da mudança deve
sair 0. Ele não altera nada — só chama `codebuild batch-get-projects`,
`ec2 describe-subnets` e `ec2 describe-network-interfaces`.

Vale rodá-lo COM os builds em execução e um deploy em curso: com o cluster ocioso a
medição é otimista, porque a folga oscila com o ciclo das tarefas ECS.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
TRÊS PERGUNTAS QUE SÓ VOCÊS PODEM RESPONDER
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

1. **O SONAR_URL é público ou só alcançável por dentro da rede?**
   Esta é a mais importante: se for público, nada acima é necessário. Bastaria REMOVER o
   vpcConfig dos projetos de build — CodeBuild fora da VPC não consome ENI e o problema
   desaparece de graça. O fonte não é obstáculo (o CodePipeline entrega o código por
   artefato S3, não pelo GitLab), e ECR, S3, Secrets Manager, npm e yum saem por NAT ou
   endpoint público. O único consumidor de rede interna que não consegui verificar é o
   SonarQube: o secret `sonar/auth` não é legível pela role SSO e o CodeBuild mascara o
   valor no log. Se a resposta for "é público", desconsiderem as Partes 1 e 2 e nos
   digam — a mudança passa a ser de um comando, sem subnet nenhuma.

2. **O CodeBuild faz failover entre as subnets configuradas quando a primeira esgota?**
   A eficácia da Parte 1 depende disso. A AWS recomenda múltiplas subnets em AZs
   diferentes, mas não encontrei confirmação de que o serviço tenta a segunda quando a
   primeira não tem endereço. Observável no primeiro build depois da mudança.

3. **Há plano de crescimento para 172.18.32.0/24?**
   A Parte 2 consome 172.18.32.128/25, metade do espaço livre. Se houver plano de novas
   subnets de runtime, um par de /27 (29 utilizáveis cada) já resolve o problema medido e
   preserva mais espaço — nos digam e ajustamos o pedido.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
REFERÊNCIAS TÉCNICAS
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

· Spec completa:   .specs/features/codebuild-subnet-esgotada/spec.md
· Plano de tarefas: .specs/features/codebuild-subnet-esgotada/tasks.md
· Verificador:      scripts/dev/ci-subnet-headroom.mjs  (pnpm ci:subnet-check)
· Builds citados:   API-PERSONAS:5e787479-b9cf-467d-bccd-56a7f4ebef64
                    API-PERSONAS:06f21cd2-ade1-4f94-a472-0a12888ef231

Nota de contexto: os 6 projetos CodeBuild de aplicação não pertencem a nenhuma stack
CloudFormation do nosso repositório, e a VPC não tem tag `aws:cloudformation:stack-name`.
Por isso o pedido vem por e-mail e não como MR: não temos onde versionar a mudança, nem
permissão para aplicá-la (a role SSO AIRA-DEV nega `codebuild:UpdateProject` e
`ec2:CreateSubnet`). Se houver um repositório de IaC do lado de vocês onde isso deva
entrar, avisem que adaptamos o formato.

━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
APROVAÇÃO SOLICITADA
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

Aguardo aprovação ou retorno com estimativa de prazo. Fico à disposição para alinhar por
chamada, e posso acompanhar a execução rodando a verificação antes e depois.

Atenciosamente,
Diogo Miranda
Squad AIRA
diogo.miranda@mjv.com.br
