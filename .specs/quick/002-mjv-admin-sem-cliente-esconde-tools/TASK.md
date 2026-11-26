# mjv-admin sem cliente não vê as tools no menu

**Data:** 21/09/2026 · **Modo:** quick (1 arquivo + teste)
**Origem:** pedido — *"quando o usuário mjv-admin tiver logado e não selecionar
nenhum cliente o sistema DEVE deixar oculto Personas Sintéticas, Espaços e AI
Squads."*

## O que o pedido contraria

Dois comentários no código apontavam para exatamente isto:

- `AuthProvider.tsx:463` — *"Esconder o item do menu deixava o MJV sem caminho
  até essa tela. Se a guarda voltar, o menu some de novo."*
- `AppSidebarMVP.tsx:59` — *"Se alguém remover aquele escape, o defeito volta —
  e pior, porque agora a rota também fecha."*

O histórico é real: todo `@mjv.com.br` nasce com `workspaces: false`
(`user.repository.ts:90`), o `66ea6602` já pagou esse defeito uma vez, e desde
o `RequireFeature` fechar a flag fecha a rota.

## Como isso foi resolvido sem repetir o defeito

A condição vive na **sidebar**, não no `useCanUseFeature`:

```ts
const semClienteEscolhido = isMjvAdmin && currentTenantId === null;
const canUsePersonas = useCanUseFeature('personas_sinteticas') && !semClienteEscolhido;
const canUseWorkspaces = useCanUseFeature('workspaces') && !semClienteEscolhido;
const canUseAiSquad   = useCanUseFeature('ai_squad')          && !semClienteEscolhido;
```

O escape do `CLIENT_TOOLS` fica **intacto**. Consequência deliberada:

| | Antes | Agora |
|---|---|---|
| menu (Espaços, Personas, AI Squads) | aparece | **some** |
| rotas `/workspaces`, `/personas`, `/quali`, squad | abrem | **abrem** (inalterado) |
| `SelectCustomerState` dentro delas | alcançável | alcançável |
| home | dos especialistas | inalterada |
| card "Clientes" + "Novo chat" | aparecem | aparecem |

Decisão do usuário, 21/09: esconder do menu, manter as rotas.

## Recorte

Só `mjv-admin`. `mjv-member` tem escopo de clientes atribuído pelo admin e
continua como estava — ampliar mudaria o menu de quem não foi citado no pedido.

## Verificação

- `pnpm --filter web typecheck` — limpo
- `pnpm --filter web test -- src/components/shared src/providers src/features/home src/features/settings` — 63 arquivos, 921 testes, 0 falhas
- Dois testes existentes **invertidos**: `"mjv-admin autenticado e SEM cliente →
  'Clientes' e 'Espaços' juntos"` e o bloco `"a sidebar não barra mjv-* por
  conta própria"` — os dois fixavam o comportamento anterior
- Casos novos: as três somem · o card de Clientes fica · voltam com cliente
  escolhido · mjv-member intacto · customer-admin intacto
- **Mutação**: tirar `&& !semClienteEscolhido` dos três → 2 casos morrem

## Não coberto

`AppSidebarDemoFebraban.tsx` também consome `useCanUseFeature` e **não** recebeu
a regra: é a sidebar do perfil de demo do cliente, não do MJV. Se um mjv-admin
abrir o app com o perfil `demo_febraban`, aquele menu segue como estava.
