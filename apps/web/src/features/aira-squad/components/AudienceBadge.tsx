import { Building2 } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { AssociateClientsItems } from "@/components/shared/AssociateClients";
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import { audienceTone, describeAudience, type Audience } from "@/lib/audience";
import { cn } from "@/lib/utils";
import { useIsMJV, useIsMjvAdmin } from "@/providers/AuthProvider";
import { audienceForDisplay } from "../lib/filter-squads";
import { useSquadAudience } from "../lib/use-squad-audience";

interface Props {
  /** Slug do motor; `null` = preview sem motor, sempre Geral e não editável. */
  slug: string | null;
  /** Os nomes dos clientes em vez da contagem (a ficha tem espaço para dizer quais). */
  names?: boolean;
  /** `badge` (default): o selo, que para o mjv-admin é o gatilho. `button`: só o
      gatilho, "Associar a clientes", para onde a audiência já está escrita ao lado
      (a seção Clientes da ficha, que lista as tags); fora da edição não desenha nada. */
  variant?: "badge" | "button";
  /** Controlado: a audiência mostrada e quem recebe a mudança. A ficha do squad
      passa os dois (23/09) e guarda a mudança em rascunho até o Salvar; sem eles,
      cada marcação grava na hora pelo `PUT`, como sempre. */
  value?: Audience;
  onChange?: (audience: Audience) => void;
  className?: string;
}

/**
 * O selo da audiência do squad: `Geral · Interno · N clientes`. Só a MJV vê (o cliente
 * só enxerga o que é seu, e o selo seria ruído). Para o mjv-admin o próprio selo abre
 * a lista de clientes, a mesma peça do ⋮ dos Espaços, sem o degrau do submenu.
 * Spec `2026-09-21-audiencia-do-squad-design.md` §5.2.
 */
export function AudienceBadge({
  slug,
  names = false,
  variant = "badge",
  value,
  onChange,
  className,
}: Props) {
  const isMjv = useIsMJV();
  const isAdmin = useIsMjvAdmin();
  const { tenants } = useTenants();
  const { audienceOf, setAudience } = useSquadAudience();
  if (!isMjv) return null;

  const audience = value ?? audienceForDisplay(slug, audienceOf);
  const rotulo =
    names && !audience.allClients && audience.tenantIds.length > 0
      ? audience.tenantIds.map((id) => tenants.find((t) => t.id === id)?.name ?? id).join(", ")
      : describeAudience(audience);

  const badge = (
    <Badge variant={audienceTone(audience)} size="2xs" className={cn("shrink-0", className)}>
      {rotulo}
    </Badge>
  );
  const editable = isAdmin && slug !== null;
  if (!editable) return variant === "button" ? null : badge;

  const gravar = (nova: Audience) => (onChange ? onChange(nova) : void setAudience(slug, nova));
  const toggleAll = () => gravar({ tenantIds: audience.tenantIds, allClients: !audience.allClients });
  const toggleClient = (id: string) =>
    gravar({
      allClients: false,
      tenantIds: audience.tenantIds.includes(id)
        ? audience.tenantIds.filter((t) => t !== id)
        : [...audience.tenantIds, id],
    });

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === "button" ? (
          /* `outline`: é a ação da seção, e o ghost só
             aparecia no hover. */
          <Button variant="outline" size="xs" className={className} onClick={(e) => e.stopPropagation()}>
            {/* O prédio do item "Clientes" da sidebar: é a mesma entidade. */}
            <Building2 className="size-3.5" />
            Associar a clientes
          </Button>
        ) : (
          /* O que clica é `<button>`: o selo dentro dele é só a pele. */
          <button
            type="button"
            aria-label="Associar a clientes"
            className="flex rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            onClick={(e) => e.stopPropagation()}
          >
            {badge}
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent size="xs" align="end" className="w-52">
        <AssociateClientsItems
          tenantIds={audience.tenantIds}
          allClients={audience.allClients}
          tenants={tenants.map((t) => ({ id: t.id, name: t.name }))}
          onToggleAll={toggleAll}
          onToggleClient={toggleClient}
        />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
