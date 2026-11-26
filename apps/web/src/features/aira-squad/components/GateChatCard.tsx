/**
 * GateChatCard — gate HITL como item da timeline do chat do hub.
 *
 * Com a pergunta do orquestrador (`gate.question`, que o motor v4 manda no frame do gate e
 * no `paused_gate`), o card mostra a pergunta e uma lista de opções, uma linha `ghost` por
 * opção com o `ListItem` do DS (rótulo e o que muda se ela for escolhida). Em escolha única
 * o clique já responde; em múltipla cada linha leva o `Checkbox` do DS, as opções acumulam e
 * `Continuar` envia. "Outro" não é opção: o `handleSend` do CanvasView roteia o texto durante
 * o gate como ajuste que já retoma a sessão.
 *
 * Sem pergunta (o orquestrador não conseguiu formulá-la, ou o motor não a pediu) o card é
 * o de sempre: título + hint + "Aprovar e continuar". O doc em validação NÃO é renderizado
 * aqui — o canvas foca a fase na aba Arquivos (focusPhaseId). Respondido, o item vira
 * registro compacto na conversa ("Respondido · rótulo" ou "Aprovado · nota").
 */

import { useEffect, useRef, useState } from "react";
import { Check, CheckCircle2, Flag } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import { Checkbox } from "@aira/ui/components/checkbox";
import { ListItem } from "@aira/ui/components/list-item";
import type { SquadGate } from "../lib/squad-engine";
import { gateHint, gateTitle } from "../lib/gate-readout";
import { cn } from "@/lib/utils";

interface GateChatCardProps {
  gate: SquadGate;
  status: "pending" | "approved";
  /** O que ficou registrado ao responder: os rótulos marcados, ou o texto do chat. */
  note?: string;
  /** Resposta em voo (retomando a sessão no motor). */
  pending: boolean;
  /** Responde o gate: ids marcados (vazio = aprovar sem escolha). */
  onAnswer: (optionIds: string[]) => void;
  /** Pedido de foco vindo do `Responder` do véu: a cada valor novo (> 0) o card
      leva o teclado ao botão de aprovar e acende o anel por um instante.
      Contador, não booleano, para o segundo clique também valer. */
  focusRequest?: number;
}

/** Quanto tempo o anel do foco fica aceso depois do `Responder`. */
const DESTAQUE_MS = 1600;

export function GateChatCard({
  gate,
  status,
  note,
  pending,
  onAnswer,
  focusRequest = 0,
}: GateChatCardProps) {
  const raizRef = useRef<HTMLDivElement>(null);
  const [destaque, setDestaque] = useState(false);
  const question = gate.question ?? null;
  const [marcadas, setMarcadas] = useState<string[]>([]);

  /* O foco espera um quadro: com a coluna do chat recolhida, o mesmo clique que
     pede o foco também a abre, e o card ainda está a 0px de largura. O botão do
     card recebe o teclado; o anel diz onde olhar a quem chegou pelo mouse, que
     não vê o `focus-visible`. */
  useEffect(() => {
    if (focusRequest <= 0 || status !== "pending") return;
    const quadro = requestAnimationFrame(() => {
      raizRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
      raizRef.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
      setDestaque(true);
    });
    const apaga = window.setTimeout(() => setDestaque(false), DESTAQUE_MS);
    return () => {
      cancelAnimationFrame(quadro);
      window.clearTimeout(apaga);
    };
  }, [focusRequest, status]);

  if (status === "approved") {
    const verbo = question ? "Respondido" : "Aprovado";
    return (
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-primary" />
        <span className="min-w-0">{note ? `${verbo} · “${note}”` : verbo}</span>
      </p>
    );
  }

  const escolher = (id: string) => {
    if (pending || !question) return;
    if (!question.multi) {
      setMarcadas([id]);
      onAnswer([id]);
      return;
    }
    setMarcadas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  /* A linha da opção. Na escolha única é um `Button` com `role="option"`, e o clique
     responde. Na múltipla é um `label` com o `Checkbox` do DS na frente: o checkbox é o
     único elemento interativo, o `label` em volta faz o clique no texto marcá-lo, e o
     `Button asChild` dá à linha o mesmo desenho ghost da escolha única. Não é o `Checkbox`
     dentro do `Button` porque seriam dois `<button>` aninhados. */
  const linha = "h-auto w-full justify-start whitespace-normal px-2.5 py-2 text-left font-normal";

  return (
    <div
      ref={raizRef}
      className={cn(
        "rounded-2xl transition-shadow duration-300",
        destaque && "ring-2 ring-primary ring-offset-2 ring-offset-background",
      )}
    >
      {question ? (
        <Card className="flex flex-col gap-3 rounded-2xl border-primary/30 bg-primary/[0.03] p-4">
          <p className="text-sm font-medium leading-relaxed text-foreground">{question.prompt}</p>
          <ul
            className="flex flex-col gap-0.5"
            role={question.multi ? "group" : "listbox"}
            aria-label={question.prompt}
          >
            {question.options.map((o) => {
              const marcada = marcadas.includes(o.id);
              const item = (
                <ListItem
                  title={<span className="text-sm text-foreground">{o.label}</span>}
                  subtitle={o.description || undefined}
                  trailing={
                    !question.multi && marcada ? <Check className="size-3.5 text-primary" /> : undefined
                  }
                  className="w-full [&_[data-slot=list-item-subtitle]]:whitespace-normal"
                />
              );
              return (
                <li key={o.id}>
                  {question.multi ? (
                    <Button
                      asChild
                      variant="ghost"
                      size="sm"
                      className={cn(
                        linha,
                        "cursor-pointer items-start gap-3",
                        marcada && "bg-accent/10",
                        pending && "pointer-events-none opacity-50",
                      )}
                    >
                      <label>
                        {/* O checkbox alinha com o TÍTULO: o invólucro mede uma linha do
                            título (`1lh` no mesmo `text-sm`), com o checkbox centrado nela. */}
                        <span className="flex h-[1lh] shrink-0 items-center text-sm">
                          <Checkbox
                            checked={marcada}
                            disabled={pending}
                            onCheckedChange={() => escolher(o.id)}
                          />
                        </span>
                        {item}
                      </label>
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      type="button"
                      role="option"
                      aria-selected={marcada}
                      disabled={pending}
                      onClick={() => escolher(o.id)}
                      className={cn(linha, marcada && "bg-accent/10")}
                    >
                      {item}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {question.multi && (
            <div className="flex items-center justify-end">
              <Button
                size="sm"
                onClick={() => onAnswer(marcadas)}
                disabled={pending || marcadas.length === 0}
              >
                <CheckCircle2 className="size-3.5" />
                {pending ? "Retomando…" : "Continuar"}
              </Button>
            </div>
          )}
        </Card>
      ) : (
        <Card className="flex flex-col gap-3 rounded-2xl border-primary/30 bg-primary/[0.03] p-4">
          <div className="flex items-center gap-2">
            <Flag className="size-4 text-primary" />
            <p className="text-sm font-medium text-foreground">{gateTitle(gate)}</p>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">{gateHint(gate)}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            O documento em validação está aberto no painel ao lado. Para ajustar,
            descreva a mudança aqui no chat — ela já retoma a sessão.
          </p>
          <div className="flex items-center justify-end">
            <Button size="sm" onClick={() => onAnswer([])} disabled={pending}>
              <CheckCircle2 className="size-3.5" />
              {pending ? "Retomando…" : "Aprovar e continuar"}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
