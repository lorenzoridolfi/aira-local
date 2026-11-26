# Tools do cliente: Espaços e AI Squads — Design

**Spec:** `spec.md` · **Decisões:** `context.md`
**Data:** 2026-09-17

---

## 1. A string única

O eixo do desenho é fazer **uma string** servir aos três papéis que hoje usam três:

```
                     ANTES                                DEPOIS

  TOOL_META.key      personas_sinteticas          ─┐
  flag gravada       'Personas'                    ├─►  personas_sinteticas
  FeatureKey lida    generate_personas            ─┘
```

`ToolMeta.key` passa a ser, por contrato, **também** o nome da feature flag individual.
`FeatureKey` (web) e `TOOL_TO_FEATURE` (backend) convergem para esse mesmo valor. O
`toolKey` do `FeatureDef` — o campo que existia só para traduzir entre os dois
vocabulários — desaparece junto com o `FEATURES` local do `FeatureToggleMatrix`.

Quem manda na lista continua sendo `apps/web/src/features/tenants/tools-meta.tsx`, agora
com **três** consumidores em vez de dois (entra o `FeatureToggleMatrix`). O par no backend
é `domain/shared/tenant-tools.types.ts` + o zod do DTO — os dois têm de andar juntos, e o
comentário no topo de `tools-meta.tsx` passa a dizer isso.

## 2. Compatibilidade: um mapa de alias, dois pontos de leitura

O banco tem revogações gravadas com o vocabulário antigo. O alias é **só de leitura** e
mora num mapa único por app:

```ts
// nome legado gravado  ->  chave da tool
const LEGACY_FLAG_ALIAS = {
  'Personas': 'personas_sinteticas',
  'Pesquisa Quali': 'pesquisa_quali',
};
```

**Regra de precedência, idêntica nos dois lados:** a chave nova, quando presente, **vence**
o alias. Só assim um membro que já foi migrado não volta atrás por causa de um resto
legado no array.

| Onde | Arquivo | O que faz |
|---|---|---|
| Backend, resolução para o front | `domain/shared/feature-flags.ts` → `toEffectiveFeatureFlags` | ao montar o mapa plano, grava o legado sob a chave nova; a chave nova sobrescreve |
| Web, exibição do toggle | `FeatureToggleMatrix.isEnabled` | procura a chave; não achando, procura o alias |

O `useCanUseFeature` **não** precisa do alias se o backend já resolveu (é ele quem monta
`user.featureFlags`) — mas W13 o exige mesmo assim, porque o mapa também chega de perfis e
ambientes que não passam pelo `resolveUserFeatureFlags`. O custo é uma linha.

**A escrita nunca usa alias.** Gravar é sempre com a chave nova, e a cascata do backend
**remove** a entrada legada correspondente (B6) — é o que faz o alias ter fim.

## 3. `resolveToolsEnabled`: fallback chave a chave

```ts
export function resolveToolsEnabled(stored?: Partial<TenantToolsEnabled> | null): TenantToolsEnabled {
  const resolved = { ...DEFAULT_TOOLS_ENABLED };
  for (const { key } of TOOL_META) {
    const value = stored?.[key];
    if (typeof value === 'boolean') resolved[key] = value;
  }
  return resolved;
}
```

Duas propriedades que o `?? DEFAULT_TOOLS_ENABLED` não tinha: tool ausente do JSON vale
ligada **sem** descartar as tools que estavam lá, e chave que não é mais tool
(`aira_insights`) fica de fora do resultado em vez de vazar para a UI.

O backend precisa do mesmo raciocínio em `computeChangedFeatures`, onde hoje só o caso
`prev === null` é tratado: com `prev` sendo um objeto sem `workspaces`, `prev[tool]` é
`undefined` e o diff acusaria mudança em toda gravação. Vira `prev?.[tool] ?? true`.

## 4. `useCanUseFeature` e a dependência de `useTenant`

O hook ganha um segundo eixo:

```ts
export function useCanUseFeature(key: FeatureKey): boolean {
  const { user } = useAuth();
  const { currentTenantId } = useTenant();   // ANTES do early return: ordem de hooks
  if (!user) return false;
  if (CLIENT_TOOLS.has(key) && user.appRole.startsWith('mjv-') && currentTenantId === null) {
    return true;
  }
  return user.featureFlags?.[key] ?? DEFAULT_ON.has(key);
}
```

`CLIENT_TOOLS` é exatamente o conjunto de `TOOL_META` — as tools que o admin revoga por
cliente. `create_workspace` e `demo_febraban` ficam de fora e continuam barrando.

**Risco R-1, e por que ele é a primeira tarefa e não a última:** `useTenant` lança fora do
provider, e em `App.tsx` o `AuthProvider` (l. 58) envolve o `TenantProvider` (l. 61). Todo
consumidor precisa estar dentro do segundo. A auditoria cobre três frentes:

1. **App** — os consumidores hoje são `AppSidebarMVP`, `AppSidebarDemoFebraban` e
   `providers/demo-profile.ts` (`useIsDemoFebraban`, usado por `AppLayout`, `HomeView`,
   `LibraryView`, `ObjectivesStep`). Todos montam sob `BrowserRouter`, que está dentro do
   `TenantProvider` — a verificar, não a supor.
2. **Raiz separada** — `features/aira-squad/components/readout-print.tsx` monta
   `PrintableDeliverable` num `createRoot` próprio, **sem provider nenhum**. Se qualquer
   nó desse subárvore chamar `useCanUseFeature`, quebra em produção e não no teste.
3. **Testes** — todo teste que renderiza um desses componentes precisa do `TenantProvider`
   no wrapper. A suíte inteira é o gate; `vi.mock` do hook **esconde** o defeito, então a
   auditoria olha o wrapper, não o resultado do teste.

## 5. Sidebar: desabilitar, nunca esconder

`AppSidebarMVP.tsx` já tem o padrão (`disabled` + `tooltip` com o motivo) aplicado a
Personas e Quali (l. 363-391). Espaços e AI Squads passam a usar o mesmo:

| Entrada | Onde | Observação |
|---|---|---|
| Espaços | `AppSidebarMVP.tsx` — **dois ramos**: colapsado (l. ~200) e expandido | os dois precisam do gate; o colapsado é fácil de esquecer |
| Squads de trabalho | `AppSidebarMVP.tsx` l. ~469-481 | `/canvas/library` |
| Personas / Quali | ambos os sidebars | só troca a chave da `FeatureKey` |

`AppSidebarDemoFebraban.tsx` ganha `canUseAiSquad` além da troca de chaves.

A rota continua alcançável por URL direta — isto é gate de **navegação**, não de acesso.
Quem impede leitura fora de contexto segue sendo o `useTenantScope`, no hook de dados.

## 6. Ordem de entrega

O backend vai primeiro e sozinho é compatível com o front atual? **Não** — o zod novo
rejeita o payload do front antigo tanto quanto o contrário. Os dois lados mudam o mesmo
contrato ao mesmo tempo, então:

```
  1. Backend (B1-B9) + Web (W1-W17)   →  uma MR para develop, os dois apps
  2. MR develop → homolog              →  depois que a de develop mergear
  3. Runbook de backfill               →  documento; execução é decisão à parte
```

Portar em duas MRs separadas (uma por app) criaria uma janela com o salvar de tools
quebrado em develop. Se a revisão exigir separar, a ordem é backend primeiro **e** o web
só mergeia depois — nunca o inverso.

## 7. O que este port NÃO copia do mock

| Item | Por quê |
|---|---|
| `AppSidebar.tsx` (arquivo renomeado) | D-3 — arrasta o snapshot de 16/09 inteiro |
| `HomeView` com gate de `ai_squad` | a Plataform não tem esse gate hoje; fora do escopo |
| `apps/api-app` do mock | é só `dist/`, e **velho** — o backend é escrito aqui, não copiado (D-1) |
| Alias de leitura (W7/W13/B7) | **não existe no mock** — é adição desta entrega, exigida por D-2 |
