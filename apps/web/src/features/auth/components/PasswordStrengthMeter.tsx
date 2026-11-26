import { Check, X } from "lucide-react";
import { validatePassword } from "@/lib/password-strength";
import { COPY } from "@/lib/ui/copy";

interface Props {
  value: string;
  hideWhenEmpty?: boolean;
}

const CRITERIA: Array<{ key: "too_short" | "no_uppercase" | "no_number"; label: string }> = [
  { key: "too_short", label: COPY.errors.password.tooShort },
  { key: "no_uppercase", label: COPY.errors.password.noUppercase },
  { key: "no_number", label: COPY.errors.password.noNumber },
];

const BAR_COLORS = {
  weak: "bg-destructive",
  // amber-* mantido até `--warning` light ser reduzido pra L≈55% no DS.
  medium: "bg-amber-500",
  strong: "bg-success",
} as const;

const BAR_WIDTHS = {
  weak: "w-1/3",
  medium: "w-2/3",
  strong: "w-full",
} as const;

const STRENGTH_LABEL = {
  weak: "Fraca",
  medium: "Média",
  strong: "Forte",
} as const;

export function PasswordStrengthMeter({ value, hideWhenEmpty = true }: Props) {
  if (hideWhenEmpty && value.length === 0) return null;

  const result = validatePassword(value);
  const errorSet = new Set(result.errors);

  return (
    <div className="flex flex-col gap-1.5" aria-live="polite">
      <div className="flex items-center gap-2">
        <div className="h-1 flex-1 rounded-full bg-muted overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${BAR_COLORS[result.strength]} ${BAR_WIDTHS[result.strength]}`}
          />
        </div>
        <span className="text-[11px] text-muted-foreground tabular-nums">
          {STRENGTH_LABEL[result.strength]}
        </span>
      </div>
      <ul className="flex flex-col gap-0.5">
        {CRITERIA.map((c) => {
          const failed = errorSet.has(c.key);
          return (
            <li
              key={c.key}
              className={`flex items-center gap-1.5 text-[11px] ${failed ? "text-muted-foreground" : "text-foreground"}`}
            >
              {failed ? (
                <X className="h-3 w-3" aria-hidden />
              ) : (
                <Check className="h-3 w-3 text-success" aria-hidden />
              )}
              <span>{c.label}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
