import { Globe } from "lucide-react";
import { CardItemToggle } from "@aira/ui/components/card-item-toggle";

/**
 * **Buscar na web**: a torneira `leitura.web` da fase (spec 2026-10-19 §10.4).
 *
 * Um cartão só com o interruptor, no modal **Adicionar fase** e no painel da fase,
 * abaixo de "Quem participa": ligado, todo participante busca (`true`). Quem busca,
 * com que pergunta e em que sites se decide pessoa a pessoa, no globo da linha de
 * "Quem participa" (`PhaseSeats` → `BuscaDoAgenteDialog`, 21/10, spec §10.4.3): o
 * cartão não repete a lista nem os sites, que são do squad (bloco 2).
 *
 * A frase "O motor ainda não busca na web; a fase guarda a preferência." saiu em
 * 21/10: o cartão diz o que a fase faz, não o estado do motor. O dado está
 * em `busca-na-web.ts`.
 */
export { buscaNaWeb, comBuscaNaWeb } from "./busca-na-web";

export function BuscaNaWebToggle({
  checked,
  onCheckedChange,
  id,
  disabled,
}: {
  checked: boolean;
  onCheckedChange: (ligada: boolean) => void;
  id?: string;
  disabled?: boolean;
}) {
  return (
    <CardItemToggle
      id={id}
      size="xs"
      icon={<Globe />}
      title="Buscar na web"
      checked={checked}
      onCheckedChange={onCheckedChange}
      disabled={disabled}
      className="bg-popover"
    />
  );
}
