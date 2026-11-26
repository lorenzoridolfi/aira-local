/** Modos do motor na ordem em que uma sessão os percorre, com o rótulo PT-BR.
    Modo que o corpus ganhar e não estiver aqui entra no fim, com o id cru: a
    pasta aparece, e a tradução vira uma linha nesta tabela. Lido pela estante de
    Métodos (as pastas da coluna) e pela coluna do agente em edição (os modos
    debaixo de cada método, 22/10). */
export const METHOD_MODES: Array<{ id: string; label: string }> = [
  { id: "opening", label: "Abertura" },
  { id: "inquiry", label: "Investigação" },
  { id: "divergence", label: "Divergência" },
  { id: "convergence", label: "Convergência" },
  { id: "critique", label: "Crítica" },
  { id: "synthesis", label: "Síntese" },
  { id: "verification", label: "Verificação" },
  { id: "sequence", label: "Sequência" },
];

/** O rótulo do modo, ou o id cru quando a tabela ainda não o traduz. */
export function rotuloDoModo(id: string): string {
  return METHOD_MODES.find((m) => m.id === id)?.label ?? id;
}

/** Os modos na ordem da tabela, os desconhecidos no fim. */
export function emOrdemDeModo(modos: readonly string[]): string[] {
  const posicao = (id: string) => {
    const i = METHOD_MODES.findIndex((m) => m.id === id);
    return i === -1 ? METHOD_MODES.length : i;
  };
  return [...modos].sort((a, b) => posicao(a) - posicao(b) || a.localeCompare(b));
}
