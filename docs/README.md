# Documentação — Aira Plataform

Índice da documentação técnica e de produto da plataforma.

## Arquitetura e infraestrutura

- [Arquitetura da Infraestrutura (AWS CDK)](arquitetura-cdk.md) — como o IaC em CDK é organizado: constructs, composição da stack, fluxos e convenções.
- [Diagrama de arquitetura Cloud](Diagrama%20de%20arquitetura%20Cloud.svg) — diagrama visual da arquitetura na nuvem.
- [Boas práticas](best-practices.md) — convenções e padrões de engenharia do projeto.
- [Operações imperativas no EKS (`aira-staging`)](operacoes-eks-staging.md) — registro das manipulações feitas à mão no cluster (`kubectl`/`helm`/`kcadm`) que não vivem no IaC: acesso, secrets, Helm, Keycloak, NetworkPolicy e validação.
- [Procedimento de rede/VPC (pré-CDK)](procedimento-rede-vpc.md) — criação manual da VPC e recursos de rede que o CDK apenas importa.

## Fluxos

- [Fluxo de autenticação](auth-flow.md) — fluxo de login/autenticação da plataforma.
- [Fluxo de upload chunkeado](upload_flow.md) — upload multipart de documentos.
- [Persistência de consumo LLM](llm-token-usage.md) — captura, propagação e persistência idempotente dos tokens usados na geração direta de personas.

## Setup e desenvolvimento

- [Desenvolvimento local](local-dev.md) — como rodar a plataforma localmente.
- [Keycloak — setup e troubleshooting local](keycloak-setup.md) — configuração do Keycloak no ambiente local.
- [Plano de melhorias do repositório](plano-melhorias-repositorio.md) — prioridades para segurança, qualidade, testes, CI e manutenção.

## Produto e backlog

- [Regras de negócio — Fase 1 (MVP)](regras_de_negocio_fase1.md)
- [Backlog — Fase 1: MVP](backlog_fase1_mvp.md)
- [Backlog — Fase 1: MVP (Aira)](backlog_fase1_mvp_aira.md)
- [Roteiro de homologação — Onda 1](uat-onda-1.md)

## Subpastas

- [`backend/`](backend/) — planos e notas de backend.
- [`backlog/`](backlog/) — detalhamento de fluxos do backlog.
- [`planning/`](planning/) — planejamento (ex.: templates de e-mail).
- [`review/`](review/) — materiais de revisão de UI.
- [`superpowers/`](superpowers/) — planos auxiliares.
  </content>
