import { useMemo, useState } from "react";
import { ChevronDown, MessageSquareText } from "lucide-react";
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from "@aira/ui/components/accordion";
import { Button } from "@aira/ui/components/button";
import { Heading } from "@aira/ui/components/heading";
import type { EntrevistaResultado, SinteseBloco } from "@/features/users/types";
import { generateAvatar } from "@/lib/avatar";
import { blocoAnchorId } from "./bloco-anchor";
import { BlocoRespostasPanel } from "./BlocoRespostasPanel";

interface SinteseBlocosProps {
  data: EntrevistaResultado;
  openBlocks: string[];
  onOpenBlocksChange: (values: string[]) => void;
}

export function SinteseBlocos({ data, openBlocks, onOpenBlocksChange }: SinteseBlocosProps) {
  return (
    <Accordion
      type="multiple"
      spacing="loose"
      value={openBlocks}
      onValueChange={onOpenBlocksChange}
    >
      {data.blocos.map((bloco) => (
        <BlocoItem key={bloco.titulo} bloco={bloco} data={data} />
      ))}
    </Accordion>
  );
}

function BlocoItem({ bloco, data }: { bloco: SinteseBloco; data: EntrevistaResultado }) {
  const [showRespostas, setShowRespostas] = useState(false);
  const perguntasBloco = useMemo(
    () =>
      (data.sintese_perguntas ?? [])
        .filter((sp) => sp.bloco === bloco.titulo)
        .map((sp) => ({ pergunta: sp.pergunta, sintese: sp.sintese })),
    [data.sintese_perguntas, bloco.titulo],
  );
  const hasRespostas = perguntasBloco.length > 0;

  return (
    <AccordionItem
      value={bloco.titulo}
      id={blocoAnchorId(bloco.titulo)}
      variant="card"
      className="scroll-mt-20"
    >
      <AccordionTrigger size="lg" subtitle={bloco.subtitulo}>
        <Heading variant="h6" as="h3">{bloco.titulo}</Heading>
      </AccordionTrigger>
      <AccordionContent>
        <div className="flex gap-6">
          {/* Left — synthesis text */}
          <div className="flex-1 min-w-0">
            <p data-text-comprido="true" className="text-sm text-foreground/90 leading-relaxed whitespace-pre-line">{bloco.texto}</p>
          </div>

          {/* Right — pull-quotes */}
          {bloco.citacoes.length > 0 && (
            <div className="w-[220px] shrink-0 flex flex-col gap-4 border-l border-border pl-5">
              {bloco.citacoes.map((citacao) => {
                const persona = data.personas.find((p) => p.persona_id === citacao.persona_id);
                return (
                  <div key={`${citacao.persona_id}::${citacao.texto}`} className="flex items-start gap-2.5">
                    {persona && (
                      <img
                        src={generateAvatar({ seed: persona.nome, sexo: persona.info.genero as "Feminino" | "Masculino", idade: persona.info.idade })}
                        alt={persona.nome}
                        className="size-6 rounded-full shrink-0 mt-0.5"
                      />
                    )}
                    <p className="text-xs italic leading-relaxed text-secondary-foreground">
                      "{citacao.texto}"
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Respostas do bloco — expansível (só quando há respostas) */}
        {hasRespostas && (
          <div className="mt-5 pt-4 border-t border-border">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowRespostas((v) => !v)}
              aria-expanded={showRespostas}
              className="-ml-2 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
            >
              <MessageSquareText className="size-3.5" />
              Respostas do bloco
              <ChevronDown
                className={`size-3.5 transition-transform ${showRespostas ? "rotate-180" : ""}`}
              />
            </Button>
            {showRespostas && <BlocoRespostasPanel perguntas={perguntasBloco} />}
          </div>
        )}
      </AccordionContent>
    </AccordionItem>
  );
}
