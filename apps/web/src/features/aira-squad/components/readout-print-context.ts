/**
 * Contexto do modo de impressão do entregável (PDF via print do navegador).
 *
 * `true` = o readout está sendo renderizado para papel A4: sem abas (cada aba
 * vira um capítulo em sequência), sem ScrollArea/sticky, cards expansíveis
 * abertos. Arquivo próprio (sem JSX nem imports de componentes) para o
 * ExpandableCard e os blocos consumirem sem criar ciclo com o despachante.
 */

import { createContext, useContext } from "react";

export const ReadoutPrintContext = createContext(false);

/** `true` quando o readout está renderizando para impressão (PDF A4). */
export function useReadoutPrint(): boolean {
  return useContext(ReadoutPrintContext);
}
