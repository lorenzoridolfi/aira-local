import { Input } from "@aira/ui/components/input";
import { ToggleGroup, ToggleGroupItem } from "@aira/ui/components/toggle-group";

/**
 * **"Métodos que as lentes recebem"** (MET-16, 21/10): quanto do repertório de
 * cada agente entra na fase. Três respostas — **Todos** · **Nenhum** · **Até N** —
 * que são os três valores de `inject_methods` no banco: `null`, `0` e N ≥ 1.
 *
 * Cada lente convocada recebe o repertório do SEU agente e escolhe o que abrir
 * (AD-30); o autor só corta. "Até N" é um teto de aberturas por lente, não uma
 * escolha de quais métodos — por isso a tela não lista métodos aqui.
 *
 * Mesmo feitio do HITL logo acima (`HumanInteractionChoice`): `ToggleGroup`
 * `outline` `xs`, vazio ignorado (o Radix deixa desmarcar e a fase sempre tem
 * resposta), e a frase embaixo diz o que a resposta faz.
 *
 * Sem estado local: o valor mora no spec da fase, e o `PhaseSection` não é
 * remontado ao trocar de fase (ver `PhaseSeats`).
 */

type Corte = "todos" | "nenhum" | "ate";

const OPCOES: readonly { value: Corte; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "nenhum", label: "Nenhum" },
  { value: "ate", label: "Até N" },
];

/** Ausente (fixture, rascunho antigo) é "todos", o mesmo default do servidor. */
function corteDe(valor: number | null | undefined): Corte {
  if (valor == null) return "todos";
  return valor === 0 ? "nenhum" : "ate";
}

/** O teto com que "Até N" começa: o que a fase já tinha, ou 1. */
const TETO_INICIAL = 1;

function valorDe(corte: Corte, atual: number | null | undefined): number | null {
  if (corte === "todos") return null;
  if (corte === "nenhum") return 0;
  return atual != null && atual >= 1 ? atual : TETO_INICIAL;
}

/** O que foi digitado, se for um teto válido (inteiro ≥ 1); senão, `null` e o
    campo fica como estava — o backend recusaria negativo com 422, e 0 é "Nenhum". */
function tetoDigitado(texto: string): number | null {
  const n = Number(texto);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

function frase(corte: Corte, teto: number | null | undefined): string {
  if (corte === "todos") return "Cada lente recebe o repertório inteiro do seu agente.";
  if (corte === "nenhum") return "As lentes trabalham sem métodos nesta fase.";
  return teto === 1
    ? "Cada lente abre no máximo 1 método do repertório do seu agente."
    : `Cada lente abre no máximo ${teto} métodos do repertório do seu agente.`;
}

export function MethodsCutChoice({
  value,
  label,
  onChange,
}: {
  /** `inject_methods` da fase: `null` = todos · `0` = nenhum · N = até N. */
  value: number | null | undefined;
  /** Nome acessível do seletor: quem lê tela precisa saber de que fase é. */
  label: string;
  onChange: (injectMethods: number | null) => void;
}) {
  const corte = corteDe(value);
  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <ToggleGroup
          type="single"
          variant="outline"
          size="xs"
          value={corte}
          onValueChange={(v) => {
            if (v) onChange(valorDe(v as Corte, value));
          }}
          aria-label={label}
          className="flex-wrap"
        >
          {OPCOES.map((o) => (
            <ToggleGroupItem key={o.value} value={o.value}>
              <span>{o.label}</span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        {corte === "ate" && (
          <Input
            type="number"
            min={1}
            step={1}
            aria-label={`Até quantos métodos · ${label}`}
            className="h-7 w-20"
            value={value ?? TETO_INICIAL}
            onChange={(e) => {
              const teto = tetoDigitado(e.target.value);
              if (teto !== null) onChange(teto);
            }}
          />
        )}
      </div>
      <p className="text-caption text-muted-foreground">{frase(corte, value)}</p>
    </div>
  );
}
