import { useCanUseFeature } from "./AuthProvider";
import { useTenant } from "./TenantProvider";
import { useTenantsContext } from "./TenantsProvider";

/**
 * Perfil demo-febraban — gate de apresentação do demo da Febraban Tech.
 *
 * O perfil NÃO é uma role nem um build separado: é uma feature flag por
 * usuário/cliente (`demo_febraban`), resolvida pelo mesmo caminho de todas as
 * outras — backend → `user.featureFlags` → `useCanUseFeature`. Ligar o perfil é
 * gravar `{ name: 'demo_febraban', enable: true }` no registro do usuário (ou do
 * mjv-assignment); não há migração de schema envolvida.
 *
 * Este arquivo é a FONTE ÚNICA da pergunta "o perfil está ativo?". Quem precisa
 * saber (hoje: AppLayout, para escolher a sidebar, e HomeView, para montar os
 * desafios sugeridos) importa daqui — nunca chama `useCanUseFeature` com a
 * string solta. Vive fora do AuthProvider pelo mesmo motivo de `app-role.ts`:
 * helper de perfil é código de produto, não infraestrutura de autenticação.
 *
 * ⚠️ A chave NÃO pode entrar no `DEFAULT_ON` do AuthProvider. Lá, chave ausente
 * significa "ligada por padrão" — o que ligaria o demo para todos os usuários.
 * O default-off está travado por teste em `demo-profile.test.tsx`.
 */
export const DEMO_FEBRABAN_FLAG = "demo_febraban" as const;

/** `true` quando a conta atual está no perfil demo-febraban. */
export function useIsDemoFebraban(): boolean {
  return useCanUseFeature(DEMO_FEBRABAN_FLAG);
}

/**
 * Slug do cliente Febraban no seletor de clientes. Slug, e não id: o id do
 * tenant muda entre dev, homolog e prod; o slug é o mesmo nos três.
 */
export const FEBRABAN_TENANT_SLUG = "febraban2026" as const;

/**
 * `true` quando o MJV escolheu o cliente Febraban no seletor de clientes.
 *
 * Liga SÓ os desafios sugeridos da home — não o perfil inteiro: a sidebar, a
 * biblioteca e o wizard da Quali seguem no `useIsDemoFebraban`. A lista vem do
 * mesmo `TenantsProvider` que alimenta o `TenantSwitcher`, então "selecionado"
 * aqui é exatamente o que o seletor mostra. `customer-*` não tem seletor; o
 * usuário do próprio cliente continua ligado pela flag.
 */
export function useIsFebrabanTenantSelected(): boolean {
  const { currentTenantId } = useTenant();
  const { tenants } = useTenantsContext();
  return tenants.some((t) => t.id === currentTenantId && t.slug === FEBRABAN_TENANT_SLUG);
}
