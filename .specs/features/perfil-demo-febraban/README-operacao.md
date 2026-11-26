# Perfil demo-febraban — operação

Como ligar, conferir e desligar o perfil numa conta.

## O que o perfil é

Uma feature flag chamada `demo_febraban`. Quando ligada para a conta que está
logada, o `apps/web` troca a sidebar (`AppSidebarDemoFebraban`) e passa a exibir
os desafios sugeridos na home. Nada mais muda: as rotas, as permissões e o
backend são os mesmos.

**Não há migração de schema.** O modelo já é livre:

```ts
// apps/api-app/src/domain/shared/feature-flag.types.ts
interface FeatureFlag { name: string; enable: boolean }
```

As flags vivem num array JSON — em `users.feature_flags` (vale para o próprio
tenant) ou em `mjv_customer_assignments.feature_flags` (vale por cliente, para usuários
`mjv-*`). Ligar o perfil é acrescentar uma entrada a esse array.

## Onde gravar

| Perfil da conta | Onde gravar | Efeito |
| --- | --- | --- |
| `customer-admin`, `customer-member`, `admin` | `users.feature_flags` do próprio usuário | vale sempre para aquele usuário |
| `mjv-admin`, `mjv-member` | `mjv_customer_assignments.feature_flags` do assignment naquele cliente | vale só enquanto o usuário estiver operando aquele cliente |
| `mjv-*` sem cliente selecionado | `users.feature_flags` (baseline do próprio usuário) | vale enquanto nenhum cliente estiver selecionado |

A resolução está em
`apps/api-app/src/application/use-cases/resolve-user-feature-flags.ts` e coberta
por `resolve-user-feature-flags.spec.ts` (bloco "perfil demo-febraban").

> **Decisão pendente**: qual conta fará o demo ainda não foi definida. Registre
> aqui a escolha (usuário × assignment) quando ligar pela primeira vez.

## Ligar

O array é o valor completo — preserve as flags que já existirem na conta.

```sql
-- Conta customer-*: liga o perfil preservando as flags atuais
UPDATE users
SET feature_flags = COALESCE(feature_flags, '[]'::jsonb)
  || '[{"name":"demo_febraban","enable":true}]'::jsonb
WHERE email = '<email-da-conta-do-demo>';
```

```sql
-- Conta mjv-*: liga por cliente (o usuário precisa ter assignment naquele cliente)
UPDATE mjv_customer_assignments
SET feature_flags = COALESCE(feature_flags, '[]'::jsonb)
  || '[{"name":"demo_febraban","enable":true}]'::jsonb
WHERE mjv_user_id = '<id-do-usuario>' AND customer_id = '<id-do-cliente>';
```

⚠️ Rodando duas vezes, o array fica com a entrada duplicada. `toEffectiveFeatureFlags`
resolve pela última ocorrência, então não quebra — mas limpe antes de repetir.

## Conferir

1. Logar com a conta e abrir o DevTools → a resposta de `/auth/login` (ou de
   `/auth/refresh`) traz `user.featureFlags`. Procure `demo_febraban: true`.
2. Na tela: a sidebar deve mostrar **Novo chat**, **Agents Squads**, **Sessões**
   e o grupo **Personas Sintéticas** — sem Espaços nem Clientes. Na home, o
   gatilho **Me sugira um desafio** aparece abaixo do campo de prompt.
3. `mjv-*`: o perfil só aparece com o cliente correto selecionado, se a flag
   tiver sido gravada no assignment.

## Desligar

Trocar `enable` para `false` tem o mesmo efeito prático de remover a entrada — o
front lê o valor explícito, e chave ausente também resolve como desligada.

```sql
UPDATE users
SET feature_flags = (
  SELECT COALESCE(jsonb_agg(f), '[]'::jsonb)
  FROM jsonb_array_elements(feature_flags) f
  WHERE f->>'name' <> 'demo_febraban'
)
WHERE email = '<email-da-conta-do-demo>';
```

## Invariante que não pode ser quebrada

`demo_febraban` **nunca** entra num `DEFAULT_ON`:

- `apps/api-app/src/domain/shared/feature-flags.ts` — hoje só `workspaces`;
- `apps/web/src/providers/AuthProvider.tsx` — hoje 4 chaves, sem esta.

Nesses dois lugares, chave ausente significa "ligada por padrão". Uma entrada ali
liga o demo para toda a base de usuários. Os dois lados estão travados por teste
(`resolve-user-feature-flags.spec.ts` e `demo-profile.test.tsx`), e ambos foram
verificados por mutação: acrescentar a chave ao `DEFAULT_ON` deixa os testes
vermelhos.
