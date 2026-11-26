# Fix: PersonaExplorerModal não atualiza dados ao trocar persona na sidebar

## Problema

No `PersonaExplorerModal`, ao clicar em uma persona diferente na sidebar, o painel principal não reflete os dados da nova persona selecionada. O modal permanece mostrando os dados da persona anteriormente exibida.

## Análise de Causa Raiz

### Causa principal: `usePersonaDetalhe` + `useFetch` com cache stale

O fluxo atual é:

1. `selectedUserId` atualiza corretamente ao clicar na sidebar (linha 280)
2. `usePersonaDetalhe` é chamado com o novo ID **somente se não está no cache** (linha 207)
3. `useFetch` internamente usa `fetchedKeyRef` para evitar refetch duplicado — mas **não limpa `data` anterior** quando a URL muda (linhas 14, 26-29 de `use-fetch.ts`)

**O bug ocorre especificamente porque:**

- Na **primeira visita** a uma persona: `useFetch` faz o fetch corretamente, porém `data` ainda contém o valor anterior até a resposta chegar. O componente exibe `selectedUser` derivado do cache (vazio) OU do `fetchedUser` anterior.
- O `fetchedUser` retornado pelo `loadData()` (linha 209) **não é reativo ao `selectedUserId`** — o hook `usePersonaDetalhe` retorna uma closure `loadData` que invoca `useFetch` internamente, mas a instância do hook é reinvocada com o ID correto. O problema é que `useFetch` mantém `data` do fetch anterior enquanto o novo não resolve.

### Causa secundária: Violação de regras de hooks

Na linha 42 de `use-personas.ts`:

```ts
const loadData = () => useFetch<PersonaProfile, PersonaProfile>(path, (res) => res);
```

`useFetch` é um hook React sendo chamado **dentro de uma closure/callback** (`loadData`), não no top-level do componente ou de outro hook. Isso viola as Rules of Hooks e causa comportamento imprevisível — o React pode não detectar mudanças de dependência corretamente.

Na linha 209 do modal:

```ts
const { data: fetchedUser, loading: detalheLoading, error: detalheError } = loadData();
```

Aqui `loadData()` **é** chamado no top-level do componente (render), então funciona como hook, mas a indireção torna o rastreamento de dependências frágil.

### Causa terciária: Cache ref não invalida re-render

O `detalheCache` (linha 192) é um `useRef<Map>`. Inserir valores nele (linha 214) **não causa re-render**. Quando o fetch completa e o cache é populado, o componente pode não re-renderizar para refletir o novo valor em `selectedUser` (linha 218).

Na prática, o `useEffect` na linha 213 **depende de `fetchedUser`**, que muda quando o fetch termina — isso deveria triggerar re-render. Mas como o `useFetch` pode não limpar `data` entre transições de URL, `fetchedUser` pode não mudar (continua com o valor antigo), e o efeito não executa.

## Requisitos da Solução

### REQ-01: Atualização reativa ao trocar persona

Ao clicar em qualquer persona na sidebar, o painel principal DEVE exibir os dados completos daquela persona dentro de tempo razoável (loading state enquanto carrega).

### REQ-02: Loading state durante transição

Enquanto os dados da nova persona são carregados, o modal DEVE exibir estado de loading (já implementado na linha 292-295), não dados stale da persona anterior.

### REQ-03: Cache de personas já visitadas

Se uma persona já foi visualizada durante a sessão do modal, ao retornar a ela os dados DEVEM ser exibidos instantaneamente do cache (comportamento existente, manter).

### REQ-04: Sem breaking changes na API do hook

A interface pública de `usePersonaDetalhe` pode mudar internamente, mas componentes que a utilizam não devem precisar de refatoração significativa.

## Abordagem de Solução Recomendada

### Opção A (Recomendada): Refatorar `usePersonaDetalhe` para ser um hook direto

Eliminar a indireção `loadData()` e fazer `usePersonaDetalhe` chamar `useFetch` diretamente no top-level:

```ts
export function usePersonaDetalhe(id: string | null | undefined): MockResourceState<PersonaProfile> {
  const path = id ? `${BASE}/personas/${id}` : null;
  return useFetch<PersonaProfile, PersonaProfile>(path, (res) => res);
}
```

**E** corrigir `useFetch` para resetar `data` quando a URL muda:

```ts
// Em use-fetch.ts, adicionar reset de data ao detectar nova URL:
useEffect(() => {
  if (!accessToken || !url) return;
  const key = `${url}::${accessToken}::${invalidateKey ?? 0}`;
  if (fetchedKeyRef.current === key) return;
  fetchedKeyRef.current = key;

  setData(null);  // ← RESET: limpa data anterior para evitar exibição stale
  setLoading(true);
  setError(null);
  // ... fetch
```

**E** no modal, simplificar o consumo:

```ts
const skipFetch = selectedUserId ? detalheCache.current.has(selectedUserId) : true;
const { data: fetchedUser, loading: detalheLoading, error: detalheError } = usePersonaDetalhe(
  skipFetch ? null : selectedUserId,
);
```

**Prós:** Corrige a violação de hooks, elimina dados stale, solução mínima.
**Contras:** `setData(null)` no `useFetch` pode afetar outros consumidores — precisa verificar se outros hooks dependem do comportamento de manter data durante refetch.

### Opção B (Alternativa): Mover o cache para state + resetar na troca

Converter `detalheCache` de `useRef<Map>` para `useState<Map>` para que atualizações no cache causem re-render:

```ts
const [detalheCache, setDetalheCache] = useState<Map<string, PersonaProfile>>(new Map());
```

**Prós:** Não mexe no `useFetch` global.
**Contras:** Não corrige a violação de hooks no `usePersonaDetalhe`; Map em state é menos ergonômico.

### Decisão

**Opção A** é preferida por corrigir o problema na raiz (hooks + data stale) e resultar em código mais idiomático.

## Escopo de Arquivos Afetados

| Arquivo | Mudança |
|---------|---------|
| `apps/web/src/features/admin/hooks/use-fetch.ts` | Adicionar `setData(null)` no início do fetch |
| `apps/web/src/features/synthetic-users/hooks/use-personas.ts` | Refatorar `usePersonaDetalhe` para retorno direto |
| `apps/web/src/features/synthetic-users/components/PersonaExplorerModal.tsx` | Ajustar consumo do hook (remover `loadData()`) |

## Riscos

- **`setData(null)` no `useFetch`**: Pode causar flash de loading em outros pontos que usam `useFetch` se eles dependem de manter `data` visível durante refetch (ex: paginação). Mitigação: verificar todos os consumidores de `useFetch` antes de aplicar.
- **Cache ref**: Se optar por manter o ref, garantir que o componente re-renderiza quando `fetchedUser` muda (o que já deveria acontecer via state do `useFetch`).
