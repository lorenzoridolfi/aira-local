import { createLucideIcon } from "lucide-react";

/**
 * astroid — ícone lucide (categorias Shapes/Math). Só existe no pacote
 * `lucide-react` a partir da linha 1.x (surgiu entre 1.11 e 1.15); o projeto
 * ainda fixa ^0.487.0, então `import { Astroid } from "lucide-react"` resolve
 * para `undefined`. Replica a geometria exata via `createLucideIcon` até o
 * projeto atualizar a lib.
 * Fonte: https://lucide.dev/icons/astroid
 */
export const Astroid = createLucideIcon("astroid", [
  [
    "path",
    {
      d: "M12.983 21.186a1 1 0 0 1-1.966 0 10 10 0 0 0-8.203-8.203 1 1 0 0 1 0-1.966 10 10 0 0 0 8.203-8.203 1 1 0 0 1 1.966 0 10 10 0 0 0 8.203 8.203 1 1 0 0 1 0 1.966 10 10 0 0 0-8.203 8.203",
      key: "1tipus",
    },
  ],
]);

export default Astroid;
