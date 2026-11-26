/**
 * ChallengeSuggestions — accordion "ghost" abaixo do PromptBar da home.
 *
 * Portado do aira-demo-febraban; só monta no perfil demo-febraban (a HomeView
 * decide, via useIsDemoFebraban).
 *
 * Fechado por padrão (home limpa); o toque no gatilho revela os desafios
 * prontos, agrupados por tema. Os chips trocam o trio de cards; ao tocar num
 * card, o texto preenche o PromptBar (via onPick) para revisão/envio — nunca
 * envia sozinho.
 *
 * Os temas são atalho de navegação — cada um leva a triagem a um recorte
 * diferente do catálogo (ver challenge-suggestions.ts). Nada de time aparece
 * aqui: a squad só se revela depois da triagem.
 */

import { useState } from "react";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@aira/ui/components/accordion";
import { PillToggleGroup } from "@/components/shared/PillToggleGroup";
import { SuggestionCard } from "@/components/shared/SuggestionCard";
import { CHALLENGE_THEMES, challengePrompt } from "./challenge-suggestions";

interface ChallengeSuggestionsProps {
  /** Texto do desafio escolhido — preenche o PromptBar. */
  onPick: (prompt: string) => void;
}

export function ChallengeSuggestions({ onPick }: ChallengeSuggestionsProps) {
  const [theme, setTheme] = useState(CHALLENGE_THEMES[0].id);
  const active = CHALLENGE_THEMES.find((t) => t.id === theme) ?? CHALLENGE_THEMES[0];

  return (
    <Accordion type="single" collapsible size="sm" className="w-full text-left">
      <AccordionItem value="suggest">
        {/* Hug no texto + centralizado abaixo do PromptBar (mx-auto na Header flex). */}
        <AccordionTrigger className="mx-auto w-fit flex-none justify-center gap-2 rounded-full text-muted-foreground">
          Me sugira um desafio
        </AccordionTrigger>
        <AccordionContent>
          <PillToggleGroup
            shape="pill"
            ariaLabel="Temas de desafio"
            items={CHALLENGE_THEMES.map((t) => ({ value: t.id, label: t.label }))}
            value={active.id}
            onValueChange={setTheme}
            className="flex flex-wrap justify-center gap-2 pb-6 pt-2"
          />
          <div className="grid grid-cols-3 gap-3">
            {/* O fato abre em peso normal e a pergunta fecha em negrito — ver
                SuggestionCard, dono da aparência compartilhada com o wizard. */}
            {active.suggestions.map((s) => (
              <SuggestionCard
                key={s.title}
                title={s.title}
                context={s.context}
                question={s.question}
                onClick={() => onPick(challengePrompt(s))}
              />
            ))}
          </div>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
