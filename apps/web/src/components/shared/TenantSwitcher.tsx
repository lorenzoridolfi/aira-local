import { useLocation, useNavigate } from 'react-router';
import { Globe, LogOut } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@aira/ui/components/avatar';
import {
  Switcher,
  SwitcherContent,
  SwitcherItem,
  SwitcherSeparator,
  SwitcherTrigger,
} from '@aira/ui/components/switcher';
import { useTenants } from '@/features/tenants/hooks/use-tenants';
import { useTenant } from '@/providers/TenantProvider';
import { useIsMjvAdmin, useIsMjvMember } from '@/providers/AuthProvider';

// Trocar de cliente mantém a rota atual (telas de seção recarregam com o novo
// tenant). Exceção: rotas de detalhe presas ao cliente anterior recuam para a
// lista/raiz da seção, senão exibiriam um recurso de outro tenant (404/dado errado).
export function tenantScopedFallback(pathname: string): string | null {
  if (/^\/workspaces\/[^/]+/.test(pathname)) return '/workspaces';
  if (/^\/settings\/tenant\/[^/]+/.test(pathname)) return '/settings';
  // Desde 23/09 o Studio recorta pelo cliente: um squad aberto pode não ser do
  // cliente novo, e a lista dos squads dele é o lugar certo para escolher outro.
  if (/^\/canvas\/studio\/squads\/[^/]+/.test(pathname)) return '/canvas/studio/squads';
  // A sala (`/canvas/:sessionId`) é do tenant da sessão: com outro cliente
  // escolhido ela responde 404. Biblioteca, triagem e as bibliotecas do Studio
  // ficam: recarregam no cliente novo.
  if (/^\/canvas\/(?!library|studio|triage)[^/]+/.test(pathname)) return '/canvas';
  return null;
}

function tenantInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

export function TenantAvatar({
  name,
  url,
  className = 'size-5',
}: {
  name: string;
  url?: string | null;
  className?: string;
}) {
  return (
    <Avatar className={`${className} shrink-0`}>
      {url && <AvatarImage src={url} alt={name} />}
      <AvatarFallback className="bg-muted text-muted-foreground text-[length:inherit]">
        {tenantInitials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

/** O cliente escolhido como FILTRO: com `semClienteVisivel` o seletor aparece também
    sem cliente, dizendo "Visão geral" (o Squad Studio, 23/09, onde ele é o filtro
    persistente da autoria). Sem a prop ele só existe com um cliente escolhido. */
export function TenantSwitcher({ semClienteVisivel = false }: { semClienteVisivel?: boolean } = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { tenants } = useTenants();
  const { currentTenantId, setCurrentTenant } = useTenant();
  const isMjvAdmin = useIsMjvAdmin();
  const isMjvMember = useIsMjvMember();

  // customer-* nunca vê. mjv-admin vê todos os tenants; mjv-member só os
  // atribuídos a ele — recorte feito pelo backend em `GET /admin/customers`.
  if (!isMjvAdmin && !isMjvMember) return null;

  if (isMjvMember && tenants.length === 0) return null;

  const tenant = tenants.find((t) => t.id === currentTenantId);
  /* "Visão geral" é o estado sem cliente, que só o mjv-admin tem (o mjv-member
     trabalha sempre dentro do escopo dele). Sem cliente escolhido, o member vê o
     seletor pedindo a escolha: escondê-lo o deixava sem porta para a aba dele. */
  const visaoGeralDisponivel = isMjvAdmin;
  if (!tenant && !semClienteVisivel) return null;

  const handleSelect = (id: string) => {
    setCurrentTenant(id);
    const fallback = tenantScopedFallback(location.pathname);
    if (fallback) navigate(fallback);
  };

  const handleExit = () => {
    setCurrentTenant(null);
    navigate('/settings/dashboard');
  };

  const handleVisaoGeral = () => {
    setCurrentTenant(null);
    const fallback = tenantScopedFallback(location.pathname);
    if (fallback) navigate(fallback);
  };

  const otherTenants = tenants.filter((t) => t.id !== tenant?.id);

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
        label={tenant ? tenant.name : visaoGeralDisponivel ? 'Visão geral' : 'Escolha um cliente'}
      />
      <SwitcherContent>
        {/* O primeiro item é o estado sem cliente: o acervo
            inteiro, como estava antes de escolher alguém. */}
        {visaoGeralDisponivel && tenant && (
          <>
            <SwitcherItem icon={<Globe className="size-4 shrink-0" />} onSelect={handleVisaoGeral}>
              Visão geral
            </SwitcherItem>
            <SwitcherSeparator />
          </>
        )}
        {otherTenants.map((t) => (
          <SwitcherItem
            key={t.id}
            icon={<TenantAvatar name={t.name} url={t.avatar_url} />}
            onSelect={() => handleSelect(t.id)}
          >
            {t.name}
          </SwitcherItem>
        ))}
        {isMjvAdmin && otherTenants.length > 0 && <SwitcherSeparator />}
        {isMjvAdmin && (
          <SwitcherItem
            icon={<LogOut className="size-4 shrink-0" />}
            onSelect={handleExit}
          >
            Sair do Admin MJV
          </SwitcherItem>
        )}
      </SwitcherContent>
    </Switcher>
  );
}
