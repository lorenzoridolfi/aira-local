import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Building2, ChevronRight, Globe } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@aira/ui/components/avatar';
import { ListItem } from '@aira/ui/components/list-item';
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@aira/ui/components/sidebar';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@aira/ui/components/dropdown-menu';
import { useTenants } from '@/features/tenants/hooks/use-tenants';
import { useTenant } from '@/providers/TenantProvider';
import { useIsMjvAdmin } from '@/providers/AuthProvider';

function tenantInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

interface Props {
  collapsed: boolean;
}

export function ClientesCard({ collapsed }: Props) {
  const navigate = useNavigate();
  const { tenants } = useTenants();
  const { currentTenantId, setCurrentTenant } = useTenant();
  const [open, setOpen] = useState(false);
  const selected = tenants.find((t) => t.id === currentTenantId);

  /* Escolher o cliente NÃO navega: a rota aberta continua aberta e recarrega
     sozinha no novo contexto — cada sítio de leitura tem o cliente na chave do
     efeito (ver `useTenantScope`). Mandar para a Home descartava o lugar onde a
     pessoa estava justamente quando ele passava a fazer sentido. */
  const handleSelect = (id: string) => {
    setCurrentTenant(id);
    setOpen(false);
  };

  // Sem clientes cadastrados, clicar em "Clientes" leva à Home (espaços internos)
  // em vez de abrir um dropdown vazio.
  const handleOpenChange = (next: boolean) => {
    if (next && tenants.length === 0) {
      navigate('/');
      return;
    }
    setOpen(next);
  };

  const visibleTenants = tenants.filter((t) => t.id !== currentTenantId);
  /* "Visão geral" volta ao estado sem cliente: até ali, escolhido
     um cliente, não havia como voltar ao acervo inteiro. Só o mjv-admin tem esse
     estado; o mjv-member trabalha sempre dentro do escopo dele. */
  const isMjvAdmin = useIsMjvAdmin();
  const mostraVisaoGeral = isMjvAdmin && currentTenantId !== null;
  const handleVisaoGeral = () => {
    setCurrentTenant(null);
    setOpen(false);
  };

  const menuContent = (
    <DropdownMenuContent
      size="xs"
      align="start"
      side="right"
      sideOffset={8}
      className="min-w-[220px]"
    >
      {mostraVisaoGeral && (
        <>
          <DropdownMenuItem onClick={handleVisaoGeral}>
            <ListItem
              leading={<Globe className="size-5 shrink-0 p-0.5 text-muted-foreground" />}
              title="Visão geral"
            />
          </DropdownMenuItem>
          <DropdownMenuSeparator />
        </>
      )}
      {visibleTenants.length === 0 ? (
        <DropdownMenuItem disabled className="text-muted-foreground">
          Nenhum outro cliente
        </DropdownMenuItem>
      ) : (
        visibleTenants.map((t) => (
          <DropdownMenuItem key={t.id} onClick={() => handleSelect(t.id)}>
            <ListItem
              leading={
                <Avatar className="size-5 shrink-0">
                  {t.avatar_url && <AvatarImage src={t.avatar_url} alt={t.name} />}
                  <AvatarFallback className="text-[9px] bg-muted-foreground/10 text-foreground">
                    {tenantInitials(t.name)}
                  </AvatarFallback>
                </Avatar>
              }
              title={t.name}
            />
          </DropdownMenuItem>
        ))
      )}
    </DropdownMenuContent>
  );

  if (collapsed) {
    return (
      <DropdownMenu open={open} onOpenChange={handleOpenChange}>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenuTrigger asChild>
              <SidebarMenuButton
                size="sm"
                tooltip={selected ? `Clientes — ${selected.name}` : 'Clientes'}
              >
                <Building2 className="size-4 transition-transform duration-200 ease-out group-hover/menu-item:scale-110" />
                <span>Clientes</span>
              </SidebarMenuButton>
            </DropdownMenuTrigger>
          </SidebarMenuItem>
        </SidebarMenu>
        {menuContent}
      </DropdownMenu>
    );
  }

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group/card flex items-center gap-3 rounded-md border border-sidebar-border bg-sidebar-accent/40 p-3 text-left transition-colors hover:bg-sidebar-accent hover:border-sidebar-accent-foreground/20 w-full"
        >
          <Building2 className="size-4 shrink-0 text-sidebar-foreground group-hover/card:text-primary transition-colors" />
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-sm font-medium text-sidebar-foreground leading-tight">
              Clientes
            </span>
            <span className="text-[10px] text-muted-foreground truncate mt-0.5 leading-tight">
              {selected ? selected.name : isMjvAdmin ? 'Visão geral' : 'Nenhum selecionado'}
            </span>
          </div>
          <ChevronRight
            className={`size-4 shrink-0 text-muted-foreground transition-opacity ${
              open ? 'opacity-100' : 'opacity-0 group-hover/card:opacity-100'
            }`}
          />
        </button>
      </DropdownMenuTrigger>
      {menuContent}
    </DropdownMenu>
  );
}
