import { ToggleStatus } from '@aira/ui/components/toggle-status';
import { useConfirm } from '@/hooks/use-confirm';
import { toast } from 'sonner';
import { toastSizeProps } from '@aira/ui/components/sonner';
import type { Tenant, TenantUpdate } from '../types';

interface Props {
  tenant: Tenant;
  onUpdate: (patch: TenantUpdate) => Promise<unknown> | unknown;
}

export function TenantStatusActions({ tenant, onUpdate }: Props) {
  const confirm = useConfirm();
  const isPaused = tenant.status === 'pausado';
  const isOverdue = isPaused && tenant.paused_reason === 'inadimplencia';

  const handlePause = async () => {
    const ok = await confirm({
      title: `Pausar ${tenant.name}?`,
      description: 'Usuários do cliente perderão acesso até a reativação. A ação é reversível.',
      confirmLabel: 'Pausar',
      tone: 'destructive',
    });
    if (!ok) return;
    try {
      await onUpdate({ status: 'pausado', paused_reason: 'admin' });
      toast.success(`${tenant.name} pausado`, toastSizeProps('xs'));
    } catch {
      toast.error('Não foi possível pausar o cliente', toastSizeProps('xs'));
    }
  };

  const handleResume = async () => {
    if (isOverdue) {
      const ok = await confirm({
        title: `Reativar ${tenant.name} mesmo com fatura em atraso?`,
        description:
          'Existe uma cobrança em aberto. Reativar agora restaura o acesso, mas a inadimplência permanece até o pagamento ser registrado.',
        confirmLabel: 'Reativar mesmo assim',
        tone: 'destructive',
      });
      if (!ok) return;
    }
    try {
      await onUpdate({ status: 'ativo', paused_reason: undefined });
      toast.success(`${tenant.name} reativado`, toastSizeProps('xs'));
    } catch {
      toast.error('Não foi possível reativar o cliente', toastSizeProps('xs'));
    }
  };

  return (
    <ToggleStatus
      active={!isPaused}
      onToggle={(next) => (next ? void handleResume() : void handlePause())}
      activeTone="success"
      inactiveTone="warning"
      activeLabel="Cliente ativo"
      inactiveLabel="Conta pausada"
      activeAriaLabel="Pausar cliente"
      inactiveAriaLabel="Reativar cliente"
    />
  );
}
