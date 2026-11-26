import { useAuth } from "@/providers/AuthProvider";
import { ErrorState } from "@aira/ui/components/error-state";

/**
 * Mostrada quando o usuário está autenticado mas sem role aplicacional válida
 * (provisionamento incompleto no Keycloak). Em vez de degradar a customer
 * silenciosamente, bloqueia e orienta. Ver A-NEW-1 na auditoria de feedback.
 */
export function NoAccessView() {
  const { logout } = useAuth();
  return (
    <ErrorState
      title="Sua conta ainda não tem acesso"
      description="Você foi autenticado, mas sua conta não tem um perfil de acesso configurado. Fale com o administrador para liberar seu acesso."
      action={{ label: "Tentar de novo", onClick: () => window.location.reload() }}
      secondaryAction={{ label: "Sair", onClick: logout }}
    />
  );
}
