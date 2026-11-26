/**
 * SelectCustomerState.tsx
 * Vazio de "falta escolher um cliente" — distinto do vazio de "sem registros".
 * Só apresentação: quem decide exibi-lo é o consumidor.
 */

import { Building2 } from "lucide-react";

interface SelectCustomerStateProps {
  /** Nome da área, no plural e em minúsculas (ex.: "espaços", "pesquisas"). */
  areaName: string;
}

export function SelectCustomerState({ areaName }: SelectCustomerStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 rounded-lg border border-dashed border-border bg-muted/20 px-6 py-16 text-center">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10">
        <Building2 className="h-8 w-8 text-primary" />
      </div>
      <div>
        <p className="mb-1 text-base font-medium text-foreground">
          Escolha um cliente para ver {areaName}
        </p>
        <p className="mx-auto max-w-xs text-sm text-muted-foreground">
          A lista de clientes fica no menu lateral, à esquerda.
        </p>
      </div>
    </div>
  );
}
