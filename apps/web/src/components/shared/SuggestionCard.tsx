/**
 * SuggestionCard — card de sugestão pronta ("me sugira …").
 *
 * Fonte ÚNICA da aparência do card usado pelos blocos de sugestão do perfil
 * demo-febraban: os desafios da home (`ChallengeSuggestions`) e o objetivo do
 * wizard de pesquisa (`ObjectiveSuggestions`). Os dois nasceram do mesmo
 * desenho — porte do `aira-demo-febraban` — e é por isso que o card mora aqui,
 * e não duplicado em cada tela: divergir de classe vira divergir de produto.
 *
 * ESTRUTURA fato + fecho: o `context` abre em peso normal e o `question` fecha
 * em negrito, porque o que o leitor precisa reconhecer de relance é o que a
 * sessão vai responder, não o cenário que a motiva.
 *
 * O card NÃO decide o que fazer com o texto — quem monta passa `onClick`. Na
 * home o toque preenche o PromptBar; no wizard, o campo Objetivo. Em nenhum dos
 * dois ele envia sozinho.
 */

interface SuggestionCardProps {
  /** Título curto — sentence case, sem ponto final. */
  title: string;
  /** O fato que abre o card, em peso normal. */
  context: string;
  /** O fecho em negrito — na home, a pergunta que o time responde. */
  question: string;
  onClick: () => void;
}

export function SuggestionCard({ title, context, question, onClick }: SuggestionCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-full w-full flex-col rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/40 hover:bg-accent/5 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/30"
    >
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
        {context}{" "}
        <strong className="font-semibold text-foreground">{question}</strong>
      </p>
    </button>
  );
}
