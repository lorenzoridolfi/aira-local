import { X } from "lucide-react";
import { Chip } from "@aira/ui/components/chip";
import { NativeSelect } from "@aira/ui/components/native-select";
import type { StudioAgent } from "../lib/studio-types";

/**
 * Tensões (D4 — pronto no schema): com quem esta lente se atrita DE PROPÓSITO.
 * Seleção por lista (não texto livre): tensão é referência a agente do corpus,
 * e um slug digitado errado apodreceria em silêncio.
 */
interface TensionsFieldProps {
  value: string[];
  /** Todos os agentes — menos o próprio (ninguém se atrita consigo). */
  agents: StudioAgent[];
  selfSlug: string;
  onChange: (tensions: string[]) => void;
}

export function TensionsField({ value, agents, selfSlug, onChange }: TensionsFieldProps) {
  const nomePorSlug = new Map(agents.map((a) => [a.slug, a.name]));
  const disponiveis = agents.filter((a) => a.slug !== selfSlug && !value.includes(a.slug));

  return (
    <div className="grid gap-2">
      <p className="text-[11px] text-muted-foreground">
        Com quem esta lente se atrita de propósito.
      </p>
      <div className="flex flex-wrap gap-1.5">
        {value.map((slug) => (
          <Chip key={slug} variant="outline" size="sm" className="gap-1.5">
            {nomePorSlug.get(slug) ?? slug}
            <button
              type="button"
              aria-label={`Remover tensão com ${nomePorSlug.get(slug) ?? slug}`}
              onClick={() => onChange(value.filter((s) => s !== slug))}
              className="text-muted-foreground transition-colors hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          </Chip>
        ))}
        {value.length === 0 && (
          <span className="text-xs text-muted-foreground">Nenhuma tensão declarada.</span>
        )}
      </div>
      <NativeSelect
        aria-label="Adicionar tensão"
        value=""
        onChange={(e) => {
          if (e.target.value) onChange([...value, e.target.value]);
        }}
        className="h-8 max-w-sm text-xs"
      >
        <option value="">Adicionar tensão…</option>
        {disponiveis.map((a) => (
          <option key={a.slug} value={a.slug}>
            {a.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
