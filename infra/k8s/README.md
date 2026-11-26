# Manifests Kubernetes (EKS `aira-staging`)

> **Templates iniciais** dos serviços para o cluster EKS criado pela `AiraEksStack`.
> Contêm `# TODO` onde faltam env/secrets reais (DB/Redis/Anthropic). Ajuste
> antes de usar em produção. As imagens apontam para o ECR (`:latest`), portas reais dos
> Dockerfiles (gateway 3000, app 3001, auth 3002, personas 8000).

## Pré-requisitos
```bash
aws eks update-kubeconfig --name aira-staging --region us-east-1
# Se o kubectl reclamar de 'client.authentication.k8s.io/v1alpha1', atualize o
# aws-cli/kubectl ou troque para v1beta1 no ~/.kube/config.
```

## Aplicar
```bash
kubectl apply -f infra/k8s/00-namespace.yaml
kubectl apply -f infra/k8s/            # aplica todos
kubectl -n aira get pods,svc
```

## Migração do banco (Prisma)
O RDS sobe **vazio**: é preciso aplicar o schema do `api-app` antes do primeiro login, senão
`POST /auth/google/verify` falha com 502 (`table public.tenants does not exist`). O Job
`05-migrate-job.yaml` roda `prisma migrate deploy` (idempotente):
```bash
kubectl delete job aira-migrate -n aira --ignore-not-found
kubectl apply -f infra/k8s/05-migrate-job.yaml
kubectl wait --for=condition=complete job/aira-migrate -n aira --timeout=300s
kubectl logs -n aira job/aira-migrate
```
Reexecute após adicionar novas migrations (o Job tem nome imutável — recrie).

## IRSA
O service account `aira/api-app` (em `00-namespace.yaml`) está anotado com a role
`ApiAppIrsaRoleArn` (output da `AiraEksStaging`) — pods com esse SA acessam S3 documents /
SQS / Secrets sem chaves. Reconfira o ARN se a stack EKS for recriada (nome auto-gerado).

## Faltando (próximos passos)
- **Secrets/ConfigMaps** com endpoints reais: RDS (`aira-staging...rds.amazonaws.com`),
  Redis (`master.air19...cache.amazonaws.com:6379`), e os valores dos secrets do
  Secrets Manager (hoje fakes).
- **Ingress/LoadBalancer** (ex.: AWS Load Balancer Controller) para expor o `api-gateway`.
