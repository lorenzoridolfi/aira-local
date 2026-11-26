import { Building2 } from "lucide-react";
import { Banner } from "@aira/ui/components/banner";

interface Props {
  tenantName: string;
  onExit: () => void;
}

/**
 * Banner persistente: sinaliza que um MJV está operando dentro de um cliente
 * (drill-in). Não-dismissible de propósito — evita ação destrutiva no cliente
 * errado por falta de contexto visual. Ver F18/R2 na auditoria de feedback.
 */
export function TenantContextBanner({ tenantName, onExit }: Props) {
  return (
    <Banner
      tone="info"
      icon={<Building2 />}
      action={{ label: "Voltar à visão global", onClick: onExit }}
    >
      Você está gerenciando <span className="font-medium">{tenantName}</span>.
    </Banner>
  );
}
