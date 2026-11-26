import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";

/**
 * A barra de abas sublinhadas do cabeçalho de uma seção da biblioteca.
 *
 * Uma definição só para as duas seções que têm abas: Agentes (Todos ·
 * Especialistas · Stakeholders · Personas) e Squads (Todas · Ativas · Rascunhos). Nasceu em
 * 2026-09-08, quando Squads ganhou as suas — a alternativa era um segundo
 * componente com o mesmo corpo, e é a crítica que o `LibrarySectionHeader` já
 * levou: "duas cópias divergiriam no primeiro ajuste".
 *
 * `border-b-0` porque a linha de baixo é a do header, não a da barra: a aba
 * ativa pousa sobre a borda do cabeçalho, e uma segunda linha aqui a
 * duplicaria com 1px de diferença.
 */
export function SectionTabs<T extends string>({
  tabs,
  value,
  onChange,
  ariaLabel,
}: {
  tabs: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (tab: T) => void;
  /** Nome acessível da barra — não há label visível, e "Todos" sozinho não
      diz de que eixo a aba é. */
  ariaLabel: string;
}) {
  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as T)}>
      <TabsList variant="underline" size="xs" className="border-b-0" aria-label={ariaLabel}>
        {tabs.map((tab) => (
          <TabsTrigger key={tab.id} value={tab.id}>
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
