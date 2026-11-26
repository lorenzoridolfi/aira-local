/**
 * Slot reservado para charts cruzados (2+ dimensões).
 * Contrato tipado para fase 2 — hoje sempre retorna `null`.
 * Uso esperado: `<CrossChartSlot chipIds={["idade", "sexo"]} />`.
 */
interface CrossChartSlotProps {
  chipIds: string[];
}

export function CrossChartSlot(_props: CrossChartSlotProps): null {
  return null;
}
