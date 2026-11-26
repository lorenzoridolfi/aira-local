/**
 * ObjectiveSuggestions — accordion "ghost" abaixo do campo Objetivo de um grupo.
 *
 * Mesmo desenho do `ChallengeSuggestions` da home (perfil demo-febraban), com
 * duas diferenças deliberadas:
 *   - sem chips de tema: as sugestões daqui não se dividem por tema;
 *   - o alvo é o campo Objetivo **do grupo em que este accordion está montado**,
 *     não um campo único da tela. Montar um por grupo é o que elimina a
 *     ambiguidade de "qual objetivo o card preencheu".
 *
 * Fechado por padrão (o passo continua limpo). O toque no card preenche o campo
 * via `onPick` — nunca envia nem avança o wizard.
 *
 * Quem decide se isto aparece é o `ObjectivesStep`, via `useIsDemoFebraban()`.
 */

import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@aira/ui/components/accordion";
import { SuggestionCard } from "@/components/shared/SuggestionCard";
import { OBJECTIVE_SUGGESTIONS, objectivePrompt } from "../objective-suggestions";

interface ObjectiveSuggestionsProps {
  /** Texto do objetivo escolhido — preenche o campo Objetivo do grupo. */
  onPick: (objetivo: string) => void;
}

export function ObjectiveSuggestions({ onPick }: ObjectiveSuggestionsProps) {
  return (
    <Accordion type="single" collapsible size="sm" className="w-full text-left">
      <AccordionItem value="suggest">
        {/* Hug no texto + centralizado abaixo do campo (mx-auto na Header flex). */}
        <AccordionTrigger className="mx-auto w-fit flex-none justify-center gap-2 rounded-full text-muted-foreground">
          Me sugira um objetivo
        </AccordionTrigger>
        <AccordionContent>
          <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-2">
            {OBJECTIVE_SUGGESTIONS.map((s) => (
              <SuggestionCard
                key={s.title}
                title={s.title}
                context={s.context}
                question={s.question}
                onClick={() => onPick(objectivePrompt(s))}
              />
            ))}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
