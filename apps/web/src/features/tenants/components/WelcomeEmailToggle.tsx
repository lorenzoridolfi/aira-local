import type { ReactNode } from 'react';
import { CardItemToggle } from '@aira/ui/components/card-item-toggle';
import { Mail } from 'lucide-react';
import { toast } from 'sonner';
import { toastSizeProps } from '@aira/ui/components/sonner';

interface WelcomeEmailToggleProps {
  enabled: boolean;
  onChange: (next: boolean) => Promise<unknown> | unknown;
  id?: string;
  title?: string;
  description?: string | null;
  icon?: ReactNode | null;
  size?: 'xs' | 'sm' | 'md';
  // Usar em formulários onde o toggle é só estado local (sem toast de confirmação)
  silent?: boolean;
}

export function WelcomeEmailToggle({
  enabled,
  onChange,
  id,
  title = 'Email de boas-vindas',
  description = null,
  icon = <Mail />,
  size = 'xs',
  silent = false,
}: WelcomeEmailToggleProps) {
  const handleToggle = async (next: boolean) => {
    if (silent) {
      await onChange(next);
      return;
    }
    try {
      await onChange(next);
      toast.success(
        next ? 'Envio automático ativado' : 'Envio automático desativado',
        toastSizeProps('xs'),
      );
    } catch {
      toast.error('Não foi possível atualizar a configuração', toastSizeProps('xs'));
    }
  };

  return (
    <CardItemToggle
      id={id}
      size={size}
      title={title}
      description={description ?? undefined}
      icon={icon ?? undefined}
      checked={enabled}
      onCheckedChange={handleToggle}
    />
  );
}
