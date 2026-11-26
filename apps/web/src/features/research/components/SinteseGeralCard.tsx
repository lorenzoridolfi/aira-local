import { useMemo } from "react";
import {
  Clock,
  Users as UsersIcon,
  Percent,
  CircleDollarSign,
  BarChart3,
  CheckCircle2,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import type {
  SinteseGeral,
  SinteseNumeroIcon,
  EntrevistaResultado,
  EntrevistaPersona,
} from "@/features/users/types";
import { generateAvatar } from "@/lib/avatar";
import { IS_DEV } from "@/lib/env";

const NUMERO_ICON_MAP: Record<SinteseNumeroIcon, LucideIcon> = {
  clock: Clock,
  users: UsersIcon,
  percent: Percent,
  currency: CircleDollarSign,
  chart: BarChart3,
  check: CheckCircle2,
};

interface SinteseGeralCardProps {
  data: SinteseGeral;
  personas: EntrevistaPersona[];
  onHighlightClick?: (blocoTitulo: string) => void;
}

export function SinteseGeralCard({ data, personas, onHighlightClick }: SinteseGeralCardProps) {
  const persona = useMemo(() => {
    const id = data.citacao_destaque?.persona_id;
    return id ? personas.find((p) => p.persona_id === id) : undefined;
  }, [personas, data.citacao_destaque?.persona_id]);

  if (data.citacao_destaque && !persona && IS_DEV) {
    console.warn(
      `[SinteseGeralCard] persona_id "${data.citacao_destaque.persona_id}" da citação destaque não foi encontrada em data.personas. Atribuição será omitida.`,
    );
  }

  // Card do DS (border + bg-card + rounded-xl + flex-col). Override:
  //   - `gap-0` (DS default = gap-6; aqui os blocos separam-se com
  //     `border-t` explícito, não gap)
  //   - `overflow-hidden` (preserva o clip dos blocos internos no radius)
  // Antes era <section> sem aria-labelledby — migrar pra <div> via Card
  // não perde semântica útil (Card já tem data-slot identificável).
  return (
    <Card className="overflow-hidden gap-0">
      {/* Lead — análise sintética em full-width */}
      <div className="px-6 md:px-10 py-8 md:py-10">
        <div className="relative pl-5 md:pl-6 max-w-3xl">
          <div
            aria-hidden="true"
            className="absolute left-0 top-0 bottom-0 w-[2px] bg-primary"
          />
          <p className="text-lg md:text-xl font-medium tracking-tight leading-snug text-foreground">
            {data.resposta_objetivo}
          </p>
        </div>
      </div>

      {/* Achados — grid 1/4 abaixo da conclusão, com rules verticais */}
      {data.highlights.length > 0 && (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-border border-t border-border">
          {data.highlights.map((h) => {
            const clickable = !!h.bloco_origem && !!onHighlightClick;
            return (
              <li
                key={h.texto}
                className="px-6 md:px-8 py-5 md:py-6 flex gap-2.5 min-w-0"
              >
                <span
                  aria-hidden="true"
                  className="text-primary/60 text-sm leading-snug shrink-0 select-none"
                >
                  ›
                </span>
                <div className="min-w-0 flex flex-col gap-1">
                  <p className="text-sm text-foreground/85 leading-snug">{h.texto}</p>
                  {h.bloco_origem && (
                    <Button
                      variant="link"
                      size="xs"
                      disabled={!clickable}
                      onClick={() => clickable && onHighlightClick!(h.bloco_origem!)}
                      className="self-start h-auto px-0 whitespace-normal text-left break-words"
                    >
                      {h.bloco_origem}
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Números strip — faixa horizontal com ícone + rule vertical */}
      {data.numeros && data.numeros.length > 0 && (
        <div className="grid grid-cols-2 md:grid-cols-3 divide-x divide-border border-t border-border">
          {data.numeros.map((n) => {
            const Icon = n.icone ? NUMERO_ICON_MAP[n.icone] : undefined;
            return (
              <div
                key={`${n.valor}-${n.rotulo}`}
                className="px-6 md:px-10 py-5 md:py-6 flex items-center gap-3.5 md:gap-4"
              >
                {Icon && (
                  <div className="shrink-0">
                    <Icon className="size-7 md:size-8 text-primary/70" strokeWidth={1.5} />
                  </div>
                )}
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-2xl md:text-3xl font-semibold tabular-nums tracking-tight leading-none text-foreground">
                    {n.valor}
                  </span>
                  <span className="text-xs text-muted-foreground leading-tight">
                    {n.rotulo}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Citação destaque — agora bloco próprio, separado da análise */}
      {data.citacao_destaque && (
        <div className="border-t border-border px-6 md:px-10 py-5 md:py-6 flex items-start gap-3">
          {persona && (
            <img
              src={generateAvatar({
                seed: persona.nome,
                sexo: persona.info.genero as "Feminino" | "Masculino",
                idade: persona.info.idade,
              })}
              alt={persona.nome}
              className="size-8 rounded-full shrink-0"
            />
          )}
          <div className="flex flex-col gap-1 min-w-0">
            <p className="text-sm italic text-foreground/90 leading-relaxed">
              "{data.citacao_destaque.texto}"
            </p>
            {persona && (
              <span className="text-xs text-muted-foreground">
                — {persona.nome}, {persona.info.idade}, {persona.info.ocupacao}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Divergência — rodapé */}
      {data.divergencias && data.divergencias.length > 0 && (
        <div className="border-t border-border px-6 md:px-10 py-5 md:py-6 flex flex-col gap-1.5">
          <span className="text-xs font-medium text-primary/80">Divergência</span>
          {data.divergencias.map((d, i) => (
            <p key={`${d}-${i}`} className="text-sm text-foreground/80 leading-relaxed max-w-prose">
              {d}
            </p>
          ))}
        </div>
      )}
    </Card>
  );
}
