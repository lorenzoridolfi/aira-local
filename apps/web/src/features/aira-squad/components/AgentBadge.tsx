import { LandPlot, UserRound, Zap, type LucideIcon } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { ToggleGroup, ToggleGroupItem } from "@aira/ui/components/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";
import type { AgentKind } from "../types";

/** A classe do agente, como as abas de Agentes a recortam. */
export type AgentBadgeKind = AgentKind | "persona";

const CLASSE: Record<AgentBadgeKind, { rotulo: string; Icon: LucideIcon }> = {
  expert: { rotulo: "Especialista", Icon: Zap },
  stakeholder: { rotulo: "Stakeholder", Icon: LandPlot },
  persona: { rotulo: "Persona", Icon: UserRound },
};

/**
 * O crachá do agente: a CLASSE, com o ícone dela.
 *
 * As classes são as três abas de Agentes (Especialistas · Stakeholders ·
 * Personas), as que a reunião técnica de 14/09 manteve. Os arquétipos
 * (Pensador, Avaliador, Sintetizador) saíram da tela em 15/09 e não voltam:
 * o motor v2 nunca leu o `archetype`, e o papel numa mesa muda de squad para
 * squad.
 *
 * O ícone tinha saído em 14/09 porque eram dois glifos para cinco rótulos e não
 * distinguiam nada. Agora é um glifo por classe: `Zap` e `LandPlot` são os de
 * antes; `UserRound` é uma pessoa, não um grupo, porque na seção Agentes a
 * persona é um indivíduo (14/09).
 *
 * **Duas formas, por onde o crachá está** (usuário, 17/09). No CARD da grade é
 * só o ícone, com o nome no tooltip: ali o crachá é uma marca no canto, e cinco
 * cards com a palavra escrita viram cinco vezes a mesma palavra. Na FICHA
 * (`comNome`) ele escreve a classe, porque lá ele é o primeiro de uma LINHA DE
 * CRACHÁS, e os vizinhos (âmbito, validação) são todos texto: um pill de ícone
 * solto no meio deles lia-se como outra coisa. Com o nome à vista, o tooltip
 * sairia repetindo o gatilho, e `role="img"` esconderia do leitor de tela um
 * texto que está escrito.
 *
 * A classe do agente é o `kind`, a mesma chave que recorta as abas
 * (`agentsOfTab`); agente sem `kind` conta como especialista, como lá. Fica onde
 * se ESCOLHE: os cards da grade, a ficha e o dialog de escalar. No elenco não há
 * crachá: lá o nome já respondeu quem é.
 */
export function AgentBadge({
  kind = "expert",
  comNome = false,
}: {
  kind?: AgentBadgeKind;
  /** Escreve o nome da classe ao lado do ícone. É a forma da ficha. */
  comNome?: boolean;
}) {
  const { rotulo, Icon } = CLASSE[kind];
  if (comNome) {
    return (
      <Badge variant="default">
        <Icon aria-hidden="true" />
        {rotulo}
      </Badge>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Badge variant="default" role="img" aria-label={rotulo} className="w-5 px-0">
          <Icon aria-hidden="true" />
        </Badge>
      </TooltipTrigger>
      <TooltipContent side="top">{rotulo}</TooltipContent>
    </Tooltip>
  );
}

const ORDEM: AgentBadgeKind[] = ["expert", "stakeholder", "persona"];

/**
 * O crachá em EDIÇÃO (usuário, 16/09): as três classes das abas, com ícone e
 * nome, e a do agente marcada. Trocar a classe e salvar muda a aba em que o
 * agente aparece (Especialistas ↔ Stakeholders).
 *
 * `ToggleGroup type="single"` e não `ButtonGroup`: a escolha é exclusiva e
 * precisa dizer qual está marcada (radio), e o DS reserva o `ButtonGroup` para
 * ações neutras. A pele é a mesma de botões unidos (`outline`), como a forma de
 * interação do plano (`FormaChoice`), de onde vem o espelho `aria-checked:`.
 *
 * Persona aparece, mas não se escolhe: a persona não é um agente do corpus, é
 * uma pessoa de Minhas Personas, com outro cadastro. Fica `aria-disabled` (e
 * não `disabled`) para o tooltip dizer por quê: o item desabilitado do DS não
 * recebe o mouse.
 */
export function AgentKindChoice({
  value,
  onChange,
}: {
  value: AgentKind;
  onChange: (kind: AgentKind) => void;
}) {
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      size="xs"
      value={value}
      /* O segundo clique no marcado devolve vazio, e agente sem classe não
         existe; Persona não se escolhe. Os dois são ignorados. */
      onValueChange={(v) => {
        if (v === "expert" || v === "stakeholder") onChange(v);
      }}
      aria-label="Classe do agente"
    >
      {ORDEM.map((kind) => {
        const { rotulo, Icon } = CLASSE[kind];
        const item = (
          <ToggleGroupItem
            key={kind}
            value={kind}
            aria-disabled={kind === "persona" || undefined}
            className="aria-checked:bg-accent/20 aria-checked:text-accent-foreground dark:aria-checked:bg-accent/30 aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
          >
            <Icon className="size-3.5" aria-hidden="true" />
            {/* `<span>` obrigatório: ver a nota do `FormaChoice` sobre
                `:only-child` e o item quadrado. */}
            <span>{rotulo}</span>
          </ToggleGroupItem>
        );
        if (kind !== "persona") return item;
        return (
          <Tooltip key={kind}>
            <TooltipTrigger asChild>{item}</TooltipTrigger>
            <TooltipContent side="top">Personas se criam em Minhas Personas.</TooltipContent>
          </Tooltip>
        );
      })}
    </ToggleGroup>
  );
}
