import type { ReactNode } from "react";
import { ListItem } from "@aira/ui/components/list-item";
import { cn } from "@/lib/utils";
import { expertAvatarSrc } from "../../../lib/expert-avatar";
import { AgentBadge } from "../../../components/AgentBadge";
import { studioAgentToExpert } from "../../lib/studio-to-vitrine";
import type { StudioAgent } from "../../lib/studio-types";

/**
 * A lista de agentes de que se escolhe UM: rosto, nome, crachá e, na segunda
 * linha, o que aquele agente vale para esta mesa (o `meta`, que quem abre
 * decide — "Traz Matriz de priorização", "Repõe Riscos por oportunidade").
 *
 * É a mesma lista nas duas portas da mesa desde 23/09: o Escalar (que grava
 * no clique) e o Trocar (que marca a linha e confirma no rodapé, porque
 * antes de trocar se lê o alcance). Até então o Trocar era um `<select>`
 * nativo, que não é componente do DS e não tem onde dizer o que cada um traz.
 * `selecionado` é a linha acesa (`aria-current`, como as árvores das colunas).
 */
export function AgentPickList({
  agents,
  meta,
  selecionado = null,
  vazio,
  onPick,
}: {
  /** Já filtrados e ordenados por quem abriu. */
  agents: StudioAgent[];
  /** A segunda linha de cada agente; `null` deixa a linha só com o nome. */
  meta?: (agente: StudioAgent) => ReactNode;
  selecionado?: string | null;
  /** O que dizer quando não sobra ninguém. */
  vazio: string;
  onPick: (agente: StudioAgent) => void;
}) {
  return (
    <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
      {agents.length === 0 ? (
        <p className="px-3 py-6 text-center text-sm text-muted-foreground">{vazio}</p>
      ) : (
        <ul>
          {agents.map((a) => {
            const vitrine = studioAgentToExpert(a);
            const aceso = selecionado === a.slug;
            return (
              <li key={a.slug} className="border-b border-border last:border-0">
                <button
                  type="button"
                  aria-current={aceso ? "true" : undefined}
                  onClick={() => onPick(a)}
                  className={cn(
                    "flex w-full items-center px-3 py-2 text-left hover:bg-accent/10 focus-visible:bg-accent/10 focus-visible:outline-none",
                    aceso && "bg-accent/10",
                  )}
                >
                  <ListItem
                    leading={
                      <img
                        src={expertAvatarSrc(vitrine)}
                        alt=""
                        className="size-6 rounded-full bg-muted"
                      />
                    }
                    title={<span className="text-sm">{a.name}</span>}
                    subtitle={meta?.(a)}
                    trailing={<AgentBadge kind={vitrine.kind} />}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
