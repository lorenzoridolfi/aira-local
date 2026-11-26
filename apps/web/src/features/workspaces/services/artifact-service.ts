// src/features/workspaces/services/artifact-service.ts

import type { Artifact } from "../types";
import type { PersonaProfile, EntrevistaResultado } from "@/features/users/types";
import { MOCK_USERS as INITIAL_USERS, MOCK_RESULTADOS } from "@/mocks"; // @mock
import { workspaceService } from "./workspace-service";

/**
 * Legacy hard cap usado por `serializeForContext`. Mantido apenas para não
 * quebrar qualquer consumidor antigo. O novo fluxo usa `retrievalService`
 * com um budget muito maior (~32k chars).
 */
const MAX_CONTEXT_CHARS = 4000;

function buildPersonaArtifacts(): Artifact[] {
  return INITIAL_USERS.map((user) => ({
    id: `persona-${user.id}`,
    type: "persona" as const,
    name: user.nome,
    summary: `${user.profissao}, ${user.idade} anos — ${user.cidade}`,
    data: user,
  }));
}

function buildInterviewArtifacts(): Artifact[] {
  return [
    {
      id: "interview-1",
      type: "interview" as const,
      name: MOCK_RESULTADOS.nome,
      summary: `${MOCK_RESULTADOS.stats.personas} personas, ${MOCK_RESULTADOS.stats.perguntas} perguntas, ${MOCK_RESULTADOS.stats.blocos} blocos`,
      data: MOCK_RESULTADOS,
    },
  ];
}

function serializePersona(persona: PersonaProfile): string {
  const lines = [
    `## Persona: ${persona.nome}`,
    `Idade: ${persona.idade} | Profissão: ${persona.profissao} | Cidade: ${persona.cidade}`,
    `Classe: ${persona.classe} | Escolaridade: ${persona.escolaridade} | Estado Civil: ${persona.estadoCivil}`,
    `Resumo: ${persona.resumo}`,
  ];

  if (persona.personalidade) {
    const o = persona.personalidade.ocean;
    lines.push(
      `Personalidade: Tom ${persona.personalidade.tomBase}, Decisão ${persona.personalidade.estiloDecisao}, Risco ${persona.personalidade.toleranciaRisco}`,
      `OCEAN: O=${o.openness} C=${o.conscientiousness} E=${o.extraversion} A=${o.agreeableness} N=${o.neuroticism}`
    );
  }

  if (persona.axiomas) {
    lines.push(
      `Visão: ${persona.axiomas.visaoMundo ?? ""}`,
      `Valores: ${(persona.axiomas.valoresCentrais ?? []).join(", ")}`
    );
  }

  if (persona.conhecimento) {
    lines.push(
      `Expert em: ${(persona.conhecimento.expertTopics ?? []).join(", ")}`,
      `Desconhece: ${(persona.conhecimento.ignorantTopics ?? []).join(", ")}`
    );
  }

  return lines.join("\n");
}

function serializeInterview(interview: EntrevistaResultado): string {
  const lines = [
    `## Entrevista: ${interview.nome}`,
    `Stats: ${interview.stats.personas} personas, ${interview.stats.perguntas} perguntas`,
    "",
    "### Síntese por bloco:",
  ];

  for (const [bloco, texto] of Object.entries(interview.sintese)) {
    lines.push(`**${bloco}:** ${texto}`);
  }

  lines.push("", "### Síntese por pergunta:");
  for (const sp of interview.sintese_perguntas.slice(0, 6)) {
    lines.push(`- ${sp.pergunta}: ${sp.sintese}`);
  }

  return lines.join("\n");
}

// ── Full serializers (used by retrievalService) ─────────────────────────────
// These expand *all* fields of a persona/interview so that the LLM has the
// full picture. Nothing is truncated here — budgeting happens in
// retrieval-service.ts, which picks entire artifacts.

/** Linha `Rótulo: a, b, c` — omitida quando a lista está vazia/ausente. */
function listLine(label: string, values?: string[]): string[] {
  return values?.length ? [`${label}: ${values.join(", ")}`] : [];
}

function personaIdentityLines(persona: PersonaProfile): string[] {
  const idadeFilhos = persona.idadeFilhos ? ` (${persona.idadeFilhos})` : "";
  return [
    `## Persona: ${persona.nome}`,
    `Idade: ${persona.idade} | Sexo: ${persona.sexo} | Profissão: ${persona.profissao} (${persona.cargo})`,
    `Cidade: ${persona.cidade} | Bairro: ${persona.bairro} | Classe: ${persona.classe}`,
    `Escolaridade: ${persona.escolaridade} | Estado civil: ${persona.estadoCivil} | Filhos: ${persona.filhos}${idadeFilhos}`,
    `Renda familiar: ${persona.rendaFamiliar}`,
    `Resumo: ${persona.resumo}`,
  ];
}

function timelineLine(ev: PersonaProfile["narrativa"]["timeline"][number]): string {
  const impacto = ev.impacto ? ` — ${ev.impacto}` : "";
  return `- ${ev.ano} (${ev.eventoTipo}): ${ev.descricao}${impacto}`;
}

function personaNarrativaLines(n: PersonaProfile["narrativa"]): string[] {
  if (!n) return [];
  return [
    "",
    "### Narrativa",
    `Status atual: ${n.statusAtual}`,
    `Geração: ${n.geracao}`,
    ...listLine("Referências culturais", n.referenciasCulturais),
    ...(n.timeline?.length ? ["", "Timeline:", ...n.timeline.map(timelineLine)] : []),
    ...(n.relacionamentos?.length
      ? ["", "Relacionamentos:", ...n.relacionamentos.map((r) => `- ${r.nome} (${r.relacao}): ${r.dinamica}`)]
      : []),
  ];
}

function personaPersonalidadeLines(p: PersonaProfile["personalidade"]): string[] {
  if (!p) return [];
  const o = p.ocean;
  return [
    "",
    "### Personalidade",
    `OCEAN → O=${o.openness} C=${o.conscientiousness} E=${o.extraversion} A=${o.agreeableness} N=${o.neuroticism}`,
    `Tom: ${p.tomBase} | Decisão: ${p.estiloDecisao} | Risco: ${p.toleranciaRisco} | Racionalidade: ${p.racionalidade}`,
    ...listLine("Comunicação", p.comunicacao),
    ...listLine("Valores Schwartz", p.valoresSchwartz),
  ];
}

function personaAxiomasLines(a: PersonaProfile["axiomas"]): string[] {
  if (!a) return [];
  return [
    "",
    "### Axiomas",
    `Visão de mundo: ${a.visaoMundo}`,
    ...listLine("Valores centrais", a.valoresCentrais),
    ...listLine("Antivalores", a.antiValores),
    ...listLine("Princípios éticos", a.principiosEticos),
    ...listLine("Prioridades de vida", a.prioridadesVida),
  ];
}

function personaConhecimentoLines(c: PersonaProfile["conhecimento"]): string[] {
  if (!c) return [];
  return [
    "",
    "### Conhecimento",
    ...listLine("Expert em", c.expertTopics),
    ...listLine("Intermediário em", c.intermediateTopics),
    ...listLine("Desconhece", c.ignorantTopics),
    `Aprendizado: ${c.velocidadeAprendizado} | Consciência de marca: ${c.conscienciaMarca}`,
  ];
}

export function serializePersonaFull(persona: PersonaProfile): string {
  return [
    ...personaIdentityLines(persona),
    ...personaNarrativaLines(persona.narrativa),
    ...personaPersonalidadeLines(persona.personalidade),
    ...personaAxiomasLines(persona.axiomas),
    ...personaConhecimentoLines(persona.conhecimento),
  ].join("\n");
}

/** Seção `["", "### Título", ...corpo]` — vazia quando não há itens. */
function section<T>(title: string, items: T[] | undefined, body: (item: T) => string[]): string[] {
  if (!items?.length) return [];
  return ["", title, ...items.flatMap(body)];
}

function interviewBlocoLines(b: EntrevistaResultado["blocos"][number]): string[] {
  const citacoes = b.citacoes?.length
    ? ["Citações:", ...b.citacoes.map((c) => `  > "${c.texto}" (${c.persona_id})`)]
    : [];
  return ["", `**${b.titulo}** — ${b.subtitulo}`, b.texto, ...citacoes];
}

function interviewPerguntaLines(sp: EntrevistaResultado["sintese_perguntas"][number]): string[] {
  return [`- [${sp.bloco}] ${sp.pergunta}`, `  → ${sp.sintese}`];
}

function interviewPersonaLines(p: EntrevistaResultado["personas"][number]): string[] {
  return [
    "",
    `#### ${p.nome} (${p.persona_id}) — ${p.info.genero}, ${p.info.idade}, ${p.info.ocupacao}, ${p.info.cidade}`,
    ...p.respostas.flatMap((r) => [`- [${r.bloco}] ${r.pergunta}`, `  "${r.resposta}"`]),
  ];
}

export function serializeInterviewFull(interview: EntrevistaResultado): string {
  return [
    `## Entrevista: ${interview.nome}`,
    `Stats: ${interview.stats.personas} personas · ${interview.stats.blocos} blocos · ${interview.stats.perguntas} perguntas · ${interview.stats.respostas} respostas`,
    ...section("### Blocos da síntese", interview.blocos, interviewBlocoLines),
    ...section("### Síntese por pergunta", interview.sintese_perguntas, interviewPerguntaLines),
    ...section("### Respostas por persona", interview.personas, interviewPersonaLines),
  ].join("\n");
}

export const artifactService = {
  getAvailableArtifacts: (): Artifact[] => {
    return [...buildPersonaArtifacts(), ...buildInterviewArtifacts()];
  },

  attachArtifact: async (workspaceId: string, artifactId: string): Promise<void> => {
    const ws = await workspaceService.getWorkspace(workspaceId);
    if (!ws.artifact_ids.includes(artifactId)) {
      await workspaceService.updateWorkspace(workspaceId, {
        artifact_ids: [...ws.artifact_ids, artifactId],
      });
    }
  },

  detachArtifact: async (workspaceId: string, artifactId: string): Promise<void> => {
    const ws = await workspaceService.getWorkspace(workspaceId);
    await workspaceService.updateWorkspace(workspaceId, {
      artifact_ids: ws.artifact_ids.filter((id) => id !== artifactId),
    });
  },

  serializeForContext: (artifacts: Artifact[]): string => {
    const parts: string[] = [];
    let totalChars = 0;

    for (const artifact of artifacts) {
      let text: string;
      if (artifact.type === "persona") {
        text = serializePersona(artifact.data as PersonaProfile);
      } else {
        text = serializeInterview(artifact.data as EntrevistaResultado);
      }

      if (totalChars + text.length > MAX_CONTEXT_CHARS) {
        const remaining = MAX_CONTEXT_CHARS - totalChars;
        if (remaining > 200) {
          const cutAt = text.lastIndexOf("\n", remaining);
          parts.push((cutAt > 0 ? text.substring(0, cutAt) : text.substring(0, remaining)) + "\n[...truncado]");
        } else {
          parts.push("[...truncado]");
        }
        break;
      }

      parts.push(text);
      totalChars += text.length;
    }

    return parts.join("\n\n---\n\n");
  },
};
