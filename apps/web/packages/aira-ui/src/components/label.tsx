"use client";

import * as React from "react";
import * as LabelPrimitive from "@radix-ui/react-label";

import { cn } from "../lib/utils";

/**
 * Label — o nome de um campo.
 *
 * **O peso e a cor são o que o separam do texto de apoio** (2026-09-10). Até
 * esta data o Label era `text-xs font-normal text-muted-foreground`, que é
 * exatamente a declaração de uma caption: rótulo e frase de ajuda saíam com o
 * mesmo tamanho, o mesmo peso e a mesma cor, e um painel de formulário se lia
 * como uma parede de cinza sem hierarquia. A distinção já existia no DS, no
 * `FieldLabel`/`FieldDescription` e nos pares título/descrição do
 * `CardItemToggle` e do `OptionCard`, onde o título sempre carrega
 * `font-medium text-foreground`; o que faltava era o primitivo participar dela.
 *
 * O TAMANHO não muda (12px, `text-caption`): subir para 14px como o
 * `FieldLabel` mexeria na densidade de 50 telas e no reflow de cada uma. Peso
 * (500) e cor (`foreground`) bastam para a hierarquia e não mexem em altura de
 * linha nenhuma.
 *
 * `text-caption` e não `text-xs`: é a escala do DS, e as duas resolvem para os
 * mesmos 12px pelo `@layer base` do preset. O `font-weight: 400` que esse
 * mesmo `@layer base` declara é sobrescrito pelo `font-medium` daqui, porque
 * `utilities` vem depois de `base` na ordem das camadas do Tailwind v4.
 *
 * O texto de apoio que acompanha um Label continua
 * `text-caption text-muted-foreground` — mesmo tamanho, peso e cor de antes.
 */
function Label({
  className,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-caption leading-none font-medium text-foreground select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export { Label };

