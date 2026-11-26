import { Users } from "lucide-react";
import {
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from "@aira/ui/components/dropdown-menu";

interface TenantOption {
  id: string;
  name: string;
}

interface Props {
  tenantIds: string[];
  allClients: boolean;
  tenants: TenantOption[];
  onToggleAll: () => void;
  onToggleClient: (id: string) => void;
}

/**
 * Submenu "Associar a clientes" (modelo C): checkbox "Geral" (todos os clientes)
 * + um checkbox por cliente. `onSelect preventDefault` mantém o menu aberto ao marcar.
 */
export function AssociateClientsSubmenu({
  tenantIds,
  allClients,
  tenants,
  onToggleAll,
  onToggleClient,
}: Props) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="cursor-pointer">
        <Users className="mr-2 h-4 w-4" />
        <span>Associar a clientes</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-52">
        <DropdownMenuCheckboxItem
          checked={allClients}
          onCheckedChange={onToggleAll}
          onSelect={(e) => e.preventDefault()}
        >
          Geral (todos os clientes)
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        {tenants.length === 0 ? (
          <DropdownMenuCheckboxItem checked={false} disabled className="text-muted-foreground">
            Nenhum cliente
          </DropdownMenuCheckboxItem>
        ) : (
          tenants.map((t) => (
            <DropdownMenuCheckboxItem
              key={t.id}
              checked={!allClients && tenantIds.includes(t.id)}
              disabled={allClients}
              onCheckedChange={() => onToggleClient(t.id)}
              onSelect={(e) => e.preventDefault()}
            >
              {t.name}
            </DropdownMenuCheckboxItem>
          ))
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
