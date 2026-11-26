import { Fragment } from "react";
import { Switcher, SwitcherContent, SwitcherItem, SwitcherSeparator, SwitcherTrigger } from "@aira/ui/components/switcher";
import { Astroid } from "@/components/icons/astroid";
import { nomeDoSquad } from "../shelf/ArvoreDeSquads";
import type { StudioSquad } from "../lib/studio-types";

/** Um squad do seletor, com a estrutura que ele usa (`templateDoSquad`). */
export interface SquadDaEstrutura {
  squad: StudioSquad;
  template: string | null;
}

/**
 * O squad a que a estrutura aberta corresponde, no canto da trilha da seção
 * Estrutura (26/10): o nome dele num `Switcher`, e trocar leva à estrutura do
 * outro squad, na mesma aba.
 *
 * Com squad aberto, é ele. Sem squad, é o primeiro (pelo nome) que usa a
 * estrutura aberta; sem estrutura aberta ou sem quem a use, o seletor convida
 * a escolher. No menu, os squads que usam a estrutura aberta vêm primeiro,
 * porque o comitê de crise serve a quatro.
 */
export function SeletorDeSquadDaEstrutura({
  squads,
  squadAberto,
  estruturaAberta,
  onTrocar,
}: {
  squads: readonly SquadDaEstrutura[];
  /** O slug do squad aberto no estúdio; null sem squad. */
  squadAberto: string | null;
  /** O template aberto no detalhe; null na grade. */
  estruturaAberta: string | null;
  onTrocar: (slug: string) => void;
}) {
  const usam = estruturaAberta ? squads.filter((s) => s.template === estruturaAberta) : [];
  const outros = squads.filter((s) => !usam.includes(s));
  const atual =
    squads.find((s) => s.squad.slug === squadAberto) ?? (squadAberto === null ? usam[0] : undefined);
  const grupos = [usam, outros].filter((g) => g.length > 0);

  if (squads.length === 0) return null;

  return (
    <Switcher>
      <SwitcherTrigger
        variant="ghost"
        size="sm"
        icon={<Astroid aria-hidden />}
        label={atual ? nomeDoSquad(atual.squad) : "Escolher squad"}
        aria-label={atual ? `Squad da estrutura: ${nomeDoSquad(atual.squad)}` : "Escolher squad"}
        className="max-w-60 shrink-0 [&>span]:truncate"
      />
      <SwitcherContent align="end" aria-label="Squads" className="max-h-80 overflow-y-auto">
        {grupos.map((grupo, i) => (
          <Fragment key={i}>
            {i > 0 && <SwitcherSeparator />}
            {grupo.map(({ squad }) => {
              const aceso = squad.slug === atual?.squad.slug;
              return (
                <SwitcherItem
                  key={squad.slug}
                  icon={<Astroid />}
                  onSelect={() => onTrocar(squad.slug)}
                  aria-current={aceso ? "page" : undefined}
                  className={aceso ? "font-medium text-accent-foreground" : undefined}
                >
                  {nomeDoSquad(squad)}
                </SwitcherItem>
              );
            })}
          </Fragment>
        ))}
      </SwitcherContent>
    </Switcher>
  );
}
