# 026 — Cliente selecionado morria em todo mount do `AuthProvider` (e as flags caíam para a baseline)

**Data:** 2026-09-22 · **Modo:** quick (2 arquivos de código) · **Status:** feito, não commitado

## Sintoma

Relato: *"quando o usuário seleciona um cliente/tenant e está na página home, o sistema carrega
o sidebar, mostra o prompt do ai squad quando o tenant tem o ai squad configurado e no final
perde toda a configuração."*

Precisões colhidas do usuário: **continua logado** (não cai no login) e a tela final é a
sidebar **sem as tools** + home na **órbita** das Personas.

## Causa — `user === null` significa DUAS coisas

`TenantProvider.tsx:36` tinha um ramo escrito para o logout:

```ts
useEffect(() => {
  if (!user) {
    setCurrentTenantId(null);
    window.sessionStorage.removeItem(STORAGE_KEY);   // ← apaga o cliente
    return;
  }
  ...
}, [user, currentTenantId]);
```

`user === null` é o estado de "deslogou" **e** o estado normal do **boot**, enquanto o
`/auth/refresh` de restauração está em voo. Os dois eram indistinguíveis ali.

E a destruição acontecia **cedo demais para haver recuperação**, por causa da ordem dos
efeitos do React:

```
1. render        TenantProvider lê o sessionStorage → currentTenantId = 'cliente-1'   ✅
2. efeito FILHO  (TenantProvider) user ainda null → removeItem(STORAGE_KEY)           ❌
3. efeito PAI    (AuthProvider:327) refreshForTenant(storedSelectedCustomer())
                 → lê o storage que o passo 2 apagou → refresh SEM x-customer-id
4. backend       devolve a baseline do @mjv.com.br: as três tools `false`
```

Efeito de **filho roda antes** do efeito do **pai**, e o `TenantProvider` é filho do
`AuthProvider` (`App.tsx:60-63`). Logo, todo mount do `AuthProvider` — F5, link direto, e o
remount do **Fast Refresh em dev** — apagava o cliente e rebaixava as flags.

Desfecho na tela: sessão viva, `currentTenantId` null, flags todas `false` → a sidebar tira as
tools (regra 9, `AppSidebarMVP:81`) e a home vira a órbita (quick 025). Ninguém é deslogado, o
que explica o relato.

### Por que passava calado antes de 22/09

Com as flags na baseline, `useCanUseFeature('ai_squad')` **ainda devolvia `true`** pelo escape
do `CLIENT_TOOLS` (`AuthProvider.tsx:477-479`), então a home seguia mostrando os especialistas.
A quick 025 (`&& !semClienteEscolhido`) fez a home passar a refletir o cliente — e a perda, que
já existia, ficou **visível**.

## Correção

Uma linha de comportamento: `isLoading` desempata os dois significados de `!user`.

```diff
- const { user, refreshForTenant } = useAuth();
+ const { user, isLoading, refreshForTenant } = useAuth();

  useEffect(() => {
    if (!user) {
+     if (isLoading) return;          // boot em voo: não é logout
      setCurrentTenantId(null);
      window.sessionStorage.removeItem(STORAGE_KEY);
      return;
    }
-  }, [user, currentTenantId]);
+  }, [user, isLoading, currentTenantId]);
```

`isLoading` só vira `false` quando o refresh do boot termina (ou imediatamente nas rotas
públicas de auth, `AuthProvider.tsx:317-321`). **Logout de verdade tem `isLoading === false`** e
segue limpando — coberto por teste.

Com o storage intacto no passo 2, o passo 3 passa a mandar `x-customer-id: cliente-1`, o backend
resolve as flags do cliente e a sidebar/home nascem certas.

## Verificação

Os testes novos foram rodados **sem** o fix, de propósito, para provar que pegam o defeito:

| Arquivo | Com fix | Sem o fix |
|---|---|---|
| `TenantProvider.test.tsx` | 13 passed (era 10) | **2 failed** · 11 passed |
| `AuthProvider.boot-cliente.test.tsx` (novo) | 4 passed | **3 failed** · 1 passed |

O 4º caso ("sem cliente persistido, o boot não inventa header nem cliente") passa nos dois
estados de propósito: é ele que impediria um fix que simplesmente nunca limpasse.

Regressão: `providers` + `home` + `components/shared` + `layouts` + `App.routes` + `settings` +
`research` → **1185 passed em 85 arquivos** · `tsc -b` limpo.

## Arquivos

- `apps/web/src/providers/TenantProvider.tsx` — 🟡 provider: a guarda + o racional
- `apps/web/src/providers/TenantProvider.test.tsx` — `isLoading` no mock do `useAuth` + 3 casos
- `apps/web/src/providers/AuthProvider.boot-cliente.test.tsx` — **novo**: o único teste que monta
  os dois providers juntos, que é onde o defeito vivia (mockar um só não alcança a interação)

## Risco vizinho, NÃO tratado

O mesmo "null transitório destrói estado durável" existe no `catch` dos dois refreshes
(`AuthProvider.tsx:264-266` e `288-291`): uma queda de rede momentânea zera a sessão e, por esse
mesmo ramo, apaga o cliente. É fail-closed por desenho e exigiria separar erro de rede de 401 —
outro assunto, outra entrega.
