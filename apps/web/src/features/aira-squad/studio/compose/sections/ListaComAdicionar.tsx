import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Card } from "@aira/ui/components/card";
import { IconButton } from "@aira/ui/components/icon-button";
import { Input } from "@aira/ui/components/input";

/**
 * Uma lista de frases curtas, um item por linha, com o campo e o **Adicionar** embaixo:
 * a peça das Regras do squad (`PostureSection`, 2026-09-03 a 09-15), extraída em 21/10
 * para os sites da busca na web usarem a mesma, um site por linha. As decisões são as de lá:
 *
 * - a lista é um `Card` em `bg-popover` (o `--card` é translúcido) com `divide-y`, texto
 *   em `text-small` regular;
 * - o remover só aparece no ponteiro ou no foco da linha (`group-focus-within`, para
 *   quem tabula), e não há reordenar;
 * - vazia, a lista não desenha nada (desde 21/10, sem frase de vazio), e fica só o
 *   campo;
 * - Enter no campo adiciona, como o botão.
 *
 * `normalizar` e `validar` são de quem usa: o site vira host antes de entrar, e o que
 * não é host fica no campo com a frase do erro embaixo. Item repetido não entra.
 */
export function ListaComAdicionar({
  itens,
  onChange,
  rotuloDoCampo,
  placeholder,
  rotuloDoRemover,
  rotuloDoAdicionar,
  normalizar = (texto) => texto.trim(),
  validar,
}: {
  itens: readonly string[];
  onChange: (itens: string[]) => void;
  /** O nome acessível do campo: "Nova regra do squad", "Novo site permitido". */
  rotuloDoCampo: string;
  placeholder: string;
  /** O nome acessível do remover de cada linha. */
  rotuloDoRemover: (item: string, indice: number) => string;
  /** O nome acessível do Adicionar, que contém o rótulo visível (WCAG 2.5.3): duas
      listas no mesmo bloco ("Adicionar regra", "Adicionar site") não podem ter o
      mesmo nome para quem navega por controles. */
  rotuloDoAdicionar: string;
  normalizar?: (texto: string) => string;
  /** A frase do erro quando o item não serve; `null` quando serve. */
  validar?: (item: string) => string | null;
}) {
  const [novo, setNovo] = useState("");
  const [erro, setErro] = useState<string | null>(null);

  const adicionar = () => {
    const item = normalizar(novo);
    if (!item) return;
    const motivo = validar?.(item) ?? null;
    if (motivo) {
      setErro(motivo);
      return;
    }
    if (!itens.includes(item)) onChange([...itens, item]);
    setNovo("");
    setErro(null);
  };

  return (
    <div className="grid gap-2">
      {itens.length > 0 && (
        <Card className="gap-0 overflow-hidden border-border bg-popover p-0 shadow-none">
          <ul className="divide-y divide-border">
            {itens.map((item, i) => (
              <li
                key={`${i}-${item.slice(0, 24)}`}
                className="group flex min-h-9 items-center gap-2 px-3 py-1 text-small font-normal text-foreground transition-colors hover:bg-accent/10"
              >
                <span className="min-w-0 flex-1 break-words">{item}</span>
                <IconButton
                  label={rotuloDoRemover(item, i)}
                  size="xs"
                  variant="ghost"
                  onClick={() => onChange(itens.filter((_, j) => j !== i))}
                  className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
                >
                  <X />
                </IconButton>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <div className="flex gap-2">
        <Input
          aria-label={rotuloDoCampo}
          aria-invalid={erro ? true : undefined}
          value={novo}
          placeholder={placeholder}
          onChange={(e) => {
            setNovo(e.target.value);
            if (erro) setErro(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              adicionar();
            }
          }}
        />
        <Button
          variant="outline"
          size="sm"
          aria-label={rotuloDoAdicionar}
          onClick={adicionar}
          disabled={!novo.trim()}
        >
          <Plus className="size-3.5" />
          Adicionar
        </Button>
      </div>
      {erro && (
        <p role="alert" className="text-caption text-destructive">
          {erro}
        </p>
      )}
    </div>
  );
}
