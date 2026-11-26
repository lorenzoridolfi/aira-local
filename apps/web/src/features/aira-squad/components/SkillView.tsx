import { Badge } from "@aira/ui/components/badge";
import { Heading } from "@aira/ui/components/heading";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import { SKILL_ICONS } from "./ExpertCard";
import type { Expert, ExpertSkill } from "../types";

interface SkillViewProps {
  expert: Expert;
  skill: ExpertSkill;
  /** Nome da seção a que a habilidade pertence, na linha acima do título.
      O Estúdio e o explorador de Agentes dizem "Métodos"; a biblioteca de
      Perfis, que ainda não foi renomeada, segue dizendo "Instrumentos" —
      chamar de Métodos ali criaria vocabulário que a tela não usa em mais
      lugar nenhum. Cai fora quando o rename chegar à biblioteca. */
  secao?: string;
}

/**
 * Doc da habilidade — visual no estilo das Skills do Claude: cabeçalho com
 * nome/descrição e o corpo da Habilidade.md renderizado como markdown.
 * Ocupa a largura disponível (sem max-w).
 */
export function SkillView({ expert, skill, secao = "Instrumentos" }: SkillViewProps) {
  const Icon = SKILL_ICONS[skill.icon];

  return (
    <div className="flex w-full flex-col gap-4 rounded-2xl border border-border/50 bg-card p-6">
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">{expert.name} / {secao}</p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Heading variant="h4" as="h2" className="flex items-center gap-2">
            <Icon className="size-5 shrink-0 text-muted-foreground" />
            {skill.name}
          </Heading>
          <Badge variant="default" size="xs">
            Carregável sob demanda
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">{skill.description}</p>
      </div>

      <div className="border-t border-border/50 pt-4">
        <ChatMarkdown content={buildSkillMarkdown(expert, skill)} />
      </div>
    </div>
  );
}

/* Corpo mock da Habilidade.md — gerado dos dados superficiais da skill.
   Substituir pelo conteúdo real quando as habilidades forem conectadas. */
function buildSkillMarkdown(expert: Expert, skill: ExpertSkill): string {
  return [
    `## Quando usar`,
    ``,
    `Acione esta habilidade quando a tarefa envolver ${skill.name.toLowerCase()} ` +
      `no contexto de ${expert.role.toLowerCase()}.`,
    ``,
    `## Como ${expert.name} aplica`,
    ``,
    `1. Revisa o contexto do desafio e os materiais disponíveis no espaço.`,
    `2. Aplica o método descrito nesta habilidade aos pontos levantados na triagem.`,
    `3. Registra o resultado como artefato e passa o bastão ao próximo especialista.`,
    ``,
    `## Anexos`,
    ``,
    ...skill.files.map((file) => `- ${file}`),
    ...skill.folders.map(
      (folder) => `- **${folder.name}**: ${folder.files.join(", ")}`,
    ),
  ].join("\n");
}
