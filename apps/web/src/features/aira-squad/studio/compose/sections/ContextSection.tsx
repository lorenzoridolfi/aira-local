import { Label } from "@aira/ui/components/label";
import { Textarea } from "@aira/ui/components/textarea";
import type { StudioSquad } from "../../lib/studio-types";
import { LabelHint } from "./LabelHint";

/**
 * O contexto que TODOS os agentes recebem: onde o time está — domínio,
 * situação, vocabulário a usar e a evitar.
 *
 * A outra metade do par (aonde a sessão quer CHEGAR) mora no `Alvo da sessão`
 * (`ObjectiveChainSection`), e a assimetria entre as duas é a tese do PRD §4.1,
 * não organização de formulário:
 *
 * > "um especialista que sabe aonde a sessão quer chegar escreve em direção
 * > àquilo… o contexto comum diz ao especialista ONDE ELE ESTÁ, nunca PARA ONDE
 * > O TIME VAI. Saber onde está o situa; saber para onde vai o enviesa."
 *
 * Chamava-se "Contexto comum" enquanto o gêmeo se chamava "Contexto
 * estratégico" — dois rótulos que só se distinguiam pelo adjetivo, e cada um
 * precisava de uma linha de ajuda para dizer qual era qual. Com o gêmeo
 * renomeado pelo que ele é, "comum" deixou de distinguir alguma coisa.
 */
interface ContextSectionProps {
  squad: StudioSquad;
  onChange: (updater: (atual: StudioSquad) => StudioSquad) => void;
  /** A dica do rótulo (quem lê o campo), quando a tela quer dizê-lo. O plano
      passa; o nó Definição do canva, que não passava, saiu em 11/09. */
  hint?: string;
}

export function ContextSection({ squad, onChange, hint }: ContextSectionProps) {
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center gap-1.5">
        <Label htmlFor="studio-squad-context">Contexto</Label>
        {hint && <LabelHint texto={hint} />}
      </div>
      {/* O teto é o do DS, 10 linhas e scroll (16/09). Até lá este campo tinha
          o próprio `max-h-56`, de quando o `Textarea` crescia sem limite. */}
      <Textarea
        id="studio-squad-context"
        value={squad.context}
        /* A pergunta é do Edu (21/10); o exemplo é de SITUAÇÃO, não de
           instrução: "o squad deve focar em…" é regra, e mora nas Regras do
           squad (bloco 2). */
        placeholder="Qual o assunto, o enquadramento, a situação ou as particularidades do cenário em que este squad vai estar inserido? Ex: cobrança de um banco de varejo, com clientes PF em atraso de 30 a 90 dias; diga 'cliente em atraso', nunca 'inadimplente'."
        onChange={(e) => onChange((s) => ({ ...s, context: e.target.value }))}
        className="min-h-32"
      />
    </div>
  );
}
