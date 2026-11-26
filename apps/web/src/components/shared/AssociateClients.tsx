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
 * A lista de "Associar a clientes" (modelo C): checkbox "Geral" (todos os clientes) +
 * um checkbox por cliente. `onSelect preventDefault` mantém o menu aberto ao marcar.
 *
 * Nasceu nos Espaços (`features/workspaces`) e subiu para cá em 21/09, quando o squad
 * ganhou a mesma associação. É a peça; quem precisar de variação a compõe: o submenu
 * abaixo, para um ⋮ que já tem outros itens, ou o dropdown do selo da audiência do
 * squad, que é só ela.
 */
export function AssociateClientsItems({
  tenantIds,
  allClients,
  tenants,
  onToggleAll,
  onToggleClient,
}: Props) {
  return (
    <>
      <DropdownMenuCheckboxItem
        checked={allClients}
        onCheckedChange={onToggleAll}
        onSelect={(e) => e.preventDefault()}
      >
        {/* O mesmo que a tag da ficha do squad diz para `allClients`;
            "Geral" segue só no selo, onde a contagem é curta. */}
        Todos os clientes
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
    </>
  );
}

/** A lista dentro de um submenu "Associar a clientes": o ⋮ dos Espaços. */
export function AssociateClientsSubmenu(props: Props) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger className="cursor-pointer">
        <Users className="mr-2 h-4 w-4" />
        <span>Associar a clientes</span>
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-52">
        <AssociateClientsItems {...props} />
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
