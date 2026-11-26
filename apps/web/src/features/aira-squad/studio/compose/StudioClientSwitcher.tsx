import { Globe } from "lucide-react";
import {
  Switcher,
  SwitcherContent,
  SwitcherItem,
  SwitcherSeparator,
  SwitcherTrigger,
} from "@aira/ui/components/switcher";
import { TenantAvatar } from "@/components/shared/TenantSwitcher";
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import { useIsMjvAdmin, useIsMjvMember } from "@/providers/AuthProvider";

/**
 * O cliente do Squad Studio (usuário, 15/10): um FILTRO da lista de squads, e só
 * dela. É estado do Studio, não o cliente da plataforma — escolher aqui não chama
 * `setCurrentTenant`, então a combo da sidebar, as feature flags e os demais dados
 * do Studio (participantes, personas, métodos) seguem no cliente de antes.
 *
 * Mesmo pill e mesmas regras de quem vê do `TenantSwitcher`: só a MJV; "Visão
 * geral" (sem cliente) só para o mjv-admin. Sem "Sair do Admin MJV": aqui não se
 * sai de nada.
 */
export function StudioClientSwitcher({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
}) {
  const { tenants } = useTenants();
  const isMjvAdmin = useIsMjvAdmin();
  const isMjvMember = useIsMjvMember();

  if (!isMjvAdmin && !isMjvMember) return null;
  if (isMjvMember && tenants.length === 0) return null;

  const tenant = tenants.find((t) => t.id === value);
  const outros = tenants.filter((t) => t.id !== tenant?.id);

  return (
    <Switcher>
      <SwitcherTrigger
        aria-label="Cliente"
        icon={
          tenant ? (
            <TenantAvatar name={tenant.name} url={tenant.avatar_url} className="size-3" />
          ) : (
            <Globe />
          )
        }
        label={tenant ? tenant.name : "Visão geral"}
      />
      <SwitcherContent>
        {isMjvAdmin && tenant && (
          <>
            <SwitcherItem icon={<Globe className="size-4 shrink-0" />} onSelect={() => onChange(null)}>
              Visão geral
            </SwitcherItem>
            <SwitcherSeparator />
          </>
        )}
        {outros.map((t) => (
          <SwitcherItem
            key={t.id}
            icon={<TenantAvatar name={t.name} url={t.avatar_url} />}
            onSelect={() => onChange(t.id)}
          >
            {t.name}
          </SwitcherItem>
        ))}
      </SwitcherContent>
    </Switcher>
  );
}
