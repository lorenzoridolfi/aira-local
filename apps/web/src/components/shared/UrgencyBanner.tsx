import { useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@aira/ui/components/alert';

interface UrgencyBannerProps {
  /** Mensagens a exibir (joined com ` · `). Se vazio, banner não renderiza. */
  messages: string[];
  /** Título do alerta. Default: "Atenção". */
  title?: string;
  /** Permite fechar via X. Quando false, omite o botão. Default: true. */
  dismissible?: boolean;
}

// Banner de avisos urgentes — UI genérica de Alert com botão de fechar.
// A regra que decide *quando* exibir e *o que* dizer fica no caller.
export function UrgencyBanner({ messages, title = 'Atenção', dismissible = true }: UrgencyBannerProps) {
  const [dismissed, setDismissed] = useState(false);

  if (dismissed || messages.length === 0) return null;

  return (
    <Alert
      variant="warning"
      size="xs"
      className="relative pr-8 text-amber-700 dark:text-amber-400"
    >
      <AlertTriangle />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>{messages.join(' · ')}</AlertDescription>
      {dismissible && (
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Fechar aviso"
          className="absolute top-1.5 right-1.5 flex size-5 items-center justify-center rounded-md text-current opacity-60 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-current outline-none"
        >
          <X className="size-3" />
        </button>
      )}
    </Alert>
  );
}
