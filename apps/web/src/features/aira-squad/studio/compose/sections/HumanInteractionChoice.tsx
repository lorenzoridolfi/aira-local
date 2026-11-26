import { useId } from "react";
import { RUN_MODE_TOGGLE_ENABLED } from "@/lib/env";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import { CardItemToggle } from "@aira/ui/components/card-item-toggle";
import { Checkbox } from "@aira/ui/components/checkbox";
import type { PausaDaFase } from "../phase-run-mode";
import {
  pausaSugerida,
  textoDaSugestao,
  type SugestaoDeValidacao,
} from "../../lib/validacao-humana";
import { LabelHint } from "./LabelHint";

/** Quando marcar a obrigatória: o tooltip ao lado do checkbox, e a única
    explicação do cartão. Não fala em "Auto" nem "Manual" (usuário, 23/09: quem
    opera não sabe o que é o modo); "a sessão roda direto" é como o próprio
    seletor da sessão descreve o Auto (`RunModeToggle`). */
export const OBRIGATORIA_HINT =
  "Marque quando o entregável não fecha sem o usuário: uma escolha que só ele pode fazer, " +
  "um dado que só ele tem ou um aceite antes de seguir. Marcada, a fase para e pergunta " +
  "ao usuário mesmo quando a sessão roda direto.";

/**
 * O HITL da fase: **"A fase tem validação humana (HITL)?"**, um interruptor
 * desligado por padrão, e, ligado, o checkbox **"A validação é obrigatória para
 * o usuário"**, com o tooltip que diz quando marcar. Desde 2026-09-23 (depois da
 * reunião do time).
 *
 * As mesmas três respostas de antes (`PausaDaFase`), ditas em dois passos:
 * desligado é `nunca`; ligado é `manual`; ligado e marcado é `sempre` (a
 * `pausa_obrigatoria` do corpus, que vale mesmo com a sessão em Auto). O
 * seletor de três botões (Não para · Só no Manual · Sempre) deixou o time
 * confuso: "Só no Manual" pedia saber o que é o modo da sessão antes de
 * responder se a fase tem gente. Agora a primeira pergunta é só essa, e o modo
 * aparece no tooltip de quem precisa dele.
 *
 * Não são dois interruptores, que o usuário recusou mais cedo no mesmo dia
 * ("Tem interação humana na fase?" + "Mesmo no modo Auto"): o segundo passo é
 * um checkbox dentro do cartão, uma condição da validação, não outra pergunta.
 *
 * **Sem frase embaixo** (usuário, 23/09): a linha "O squad para e pergunta ao
 * usuário… Em Auto, segue direto." repetia o título do interruptor, e o que ela
 * somava era o modo da sessão, que confunde quem opera. A única explicação é o
 * tooltip da obrigatória.
 *
 * **A sugestão** (23/09, noite): desligado, e com alguém na fase que pode
 * aplicar um método que pede o usuário (`lib/validacao-humana.ts`), o cartão
 * avisa em `text-warning` e oferece `Ligar validação`, que responde pelo grau
 * do método (obrigatória já marca o checkbox). É aviso, não preset: a fase não
 * declara o método, e ligar sozinho pararia sessões onde o autor decidiu não
 * parar. Ligada, a sugestão some: ela era sobre o desligado.
 *
 * O cartão é o de 14/09: um `Card` com o canto do `CardItemToggle`
 * (`rounded-lg`), o interruptor como primeira linha sem borda e o resto
 * embaixo, fora do `<label>` dele, para um clique no checkbox não desligar o
 * interruptor.
 */
export function HumanInteractionChoice({
  value,
  label,
  sugestoes = [],
  onChange,
}: {
  value: PausaDaFase;
  /** Nome acessível do cartão: quem lê tela precisa saber de que fase é. */
  label: string;
  /** Os pares agente × método desta fase que pedem o usuário. */
  sugestoes?: readonly SugestaoDeValidacao[];
  onChange: (pausa: PausaDaFase) => void;
}) {
  const obrigatoriaId = useId();
  const ligada = value !== "nunca";
  const sugerida = ligada ? null : pausaSugerida(sugestoes);
  return (
    <Card
      role="group"
      aria-label={label}
      className="gap-0 overflow-hidden rounded-lg border-border bg-popover p-0 shadow-none"
    >
      <CardItemToggle
        size="xs"
        title="A fase tem validação humana (HITL)?"
        checked={ligada}
        onCheckedChange={(sim) => onChange(sim ? "manual" : "nunca")}
        className="rounded-none border-0 bg-transparent"
      />
      {/* Na V1 (16/10) o checkbox fica atrás da chave que tira o seletor Manual/Auto do
          composer: com toda sessão em Manual, a opcional e a obrigatória param igual, e
          um controle sem efeito na tela é promessa vazia. O dado `sempre` fica. */}
      {ligada && RUN_MODE_TOGGLE_ENABLED && (
        <div className="px-2.5 pb-2.5">
          <div className="flex items-center gap-2">
            <Checkbox
              id={obrigatoriaId}
              size="sm"
              checked={value === "sempre"}
              onCheckedChange={(v) => onChange(v === true ? "sempre" : "manual")}
            />
            <label htmlFor={obrigatoriaId} className="cursor-pointer text-caption text-foreground">
              A validação é obrigatória para o usuário
            </label>
            <LabelHint texto={OBRIGATORIA_HINT} />
          </div>
        </div>
      )}
      {sugerida && (
        <div className="grid gap-1.5 px-2.5 pb-2.5">
          {/* `text-warning` é o token do pendente, o mesmo do resumo do plano e
              do aviso do Trocar agente: é recomendação, não erro. */}
          <p className="text-caption text-warning">{textoDaSugestao(sugestoes)}</p>
          <div>
            <Button type="button" variant="outline" size="xs" onClick={() => onChange(sugerida)}>
              Ligar validação
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
