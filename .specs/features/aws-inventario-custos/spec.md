# Inventário e custos da conta AWS da AIRA — Spec

**Escopo:** Medium (análise, sem código). Design e Tasks dispensados.
**Data:** 2026-09-29

## Objetivo

Levantar, na conta AWS que sustenta a plataforma AIRA (`546494700342`, perfil
`aws_aira_plataform`, role SSO `AIRA-DEV` somente-leitura), cada recurso que mantém no ar o web,
as APIs, as Lambdas, o banco, a rede interna e o SQS — com configuração e custo mensal para
mantê-lo habilitado.

## Requisitos

| ID | Requisito |
|----|-----------|
| AWS-INV-01 | Listar cada recurso por categoria: web, APIs (ECS), Lambdas, banco (RDS/Redis), rede (VPC, subnets, NAT, TGW, ALB, endpoints, IPs), SQS, e suporte (CI/CD, segredos, logs, segurança) |
| AWS-INV-02 | Para cada recurso: configuração relevante (tamanho, versão, AZ, rede, criptografia, escala) |
| AWS-INV-03 | Custo mensal por recurso, derivado do Cost Explorer (real) e conferido com preço on-demand us-east-1 |
| AWS-INV-04 | Histórico mensal e previsão do mês corrente |
| AWS-INV-05 | Utilização real (CPU/memória/requisições) para apontar sobredimensionamento |
| AWS-INV-06 | Recomendações de economia com impacto estimado em US$ |

## Critério de pronto

`ANALISE.md` nesta pasta cobre AWS-INV-01..06, com cada número rastreável a uma chamada
`aws` (ce, ecs, rds, elasticache, elbv2, ec2, lambda, sqs, cloudwatch).

## Fora de escopo

Aplicar qualquer mudança (a role é read-only); contas de homolog/prod, se existirem em outra conta.
