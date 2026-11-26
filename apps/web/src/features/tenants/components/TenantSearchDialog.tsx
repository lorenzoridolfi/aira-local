import {
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from '@aira/ui/components/command';
import { Avatar, AvatarFallback, AvatarImage } from '@aira/ui/components/avatar';
import type { Tenant } from '@/features/tenants/types';
import { tenantInitials } from '@/features/settings/components/SettingsAside';

interface TenantSearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenants: Tenant[];
  onSelect: (id: string) => void;
}

export function TenantSearchDialog({
  open,
  onOpenChange,
  tenants,
  onSelect,
}: TenantSearchDialogProps) {
  const handleSelect = (id: string) => {
    onSelect(id);
    onOpenChange(false);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Buscar cliente"
      description="Selecione um cliente para abrir o drill-in."
    >
      <CommandInput placeholder="Buscar cliente..." />
      <CommandList>
        <CommandEmpty>Nenhum cliente encontrado.</CommandEmpty>
        {tenants.map((t) => (
          <CommandItem
            key={t.id}
            value={t.name}
            onSelect={() => handleSelect(t.id)}
            className="gap-2"
          >
            <Avatar className="size-5 shrink-0">
              {t.avatar_url && <AvatarImage src={t.avatar_url} alt={t.name} />}
              <AvatarFallback className="text-[9px] bg-muted-foreground/10 text-foreground">
                {tenantInitials(t.name)}
              </AvatarFallback>
            </Avatar>
            <span>{t.name}</span>
          </CommandItem>
        ))}
      </CommandList>
    </CommandDialog>
  );
}
