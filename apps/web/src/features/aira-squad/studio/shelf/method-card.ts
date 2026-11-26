import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import type { MetodoFicha } from "../lib/methods-api";
import type { StudioMethod } from "../lib/studio-types";

/**
 * Remonta o `.md` do card de método a partir do que a fixture tem.
 *
 * Nada é inventado: `name`, `kind` e `modes` são o frontmatter real do arquivo
 * `library/knowledge/methods/<slug>.md`, e o resumo é o do card. O CORPO não
 * entra porque não chega ao navegador — a fixture carrega só o que o motor usa
 * para escolher método. O painel diz isso na tela, em vez de fingir que o card
 * inteiro está na mão. Ver `.specs/features/studio-squads/pendencias-backend.md` §1.
 */
export function methodCard(method: StudioMethod): string {
  const modes = method.modes.length > 0 ? `[${method.modes.join(", ")}]` : "[]";
  return [
    "---",
    `name: ${method.slug}`,
    `kind: ${method.kind}`,
    `modes: ${modes}`,
    "---",
    "",
    `# ${method.name}`,
    "",
    method.description,
    "",
  ].join("\n");
}

/** O que o card editado diz sobre o método: os campos que `methodCard` escreve. */
export interface CardLido {
  name: string;
  kind: string;
  modes: string[];
  description: string;
}

/**
 * O caminho de volta de `methodCard` (18/09, o código do detalhe passou a ser
 * editável): frontmatter → `kind` e `modes`; a linha `# ` → nome; o resto →
 * descrição. Devolve a frase de erro quando o texto não é um card. O `name:` do
 * frontmatter é o slug e não muda aqui: trocá-lo mudaria qual arquivo é o card.
 */
export function lerMethodCard(texto: string, slug: string): CardLido | string {
  const limpo = texto.replace(/\r\n/g, "\n");
  const bloco = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(limpo);
  if (!bloco) return "O card começa pelo frontmatter, entre duas linhas ---.";

  let fm: unknown;
  try {
    fm = parseYaml(bloco[1]);
  } catch {
    return "YAML inválido no frontmatter. Confira a indentação e as aspas.";
  }
  if (!fm || typeof fm !== "object" || Array.isArray(fm)) {
    return "YAML inválido no frontmatter. Confira a indentação e as aspas.";
  }
  const dados = fm as Record<string, unknown>;
  if (dados.name !== undefined && String(dados.name) !== slug) {
    return `O name do frontmatter é o slug do card e fica ${slug}.`;
  }
  const kind = typeof dados.kind === "string" ? dados.kind.trim() : "";
  if (!kind) return "Falta o kind no frontmatter.";
  const modes = dados.modes ?? [];
  if (!Array.isArray(modes) || modes.some((m) => typeof m !== "string")) {
    return "Os modes do frontmatter são uma lista, como [inquiry, opening].";
  }

  const corpo = bloco[2].trim();
  const titulo = /^# (.+)$/m.exec(corpo);
  if (!titulo || corpo.indexOf(titulo[0]) !== 0) {
    return "Falta o título do card: a primeira linha depois do frontmatter começa com # .";
  }
  return {
    name: titulo[1].trim(),
    kind,
    modes: modes as string[],
    description: corpo.slice(titulo[0].length).trim(),
  };
}

/**
 * O card INTEIRO para baixar, no formato de `library/knowledge/methods/<slug>.md` — o que
 * `corpus/parser.py:parse_method` lê: o arquivo baixado volta ao corpus sem retoque.
 *
 * Diferente de `methodCard`, aqui o corpo existe: vem da ficha (`GET /squad/v1/methods/
 * {slug}`). O frontmatter sai pelo `yaml` e não por concatenação porque a descrição é prosa
 * livre — dois-pontos ou aspas nela quebrariam o YAML montado à mão. Sem corpo (método
 * criado no Estúdio só com nome e resumo), o card cai no mesmo `# Nome` + resumo do
 * `methodCard`.
 */
export function cardParaBaixar(ficha: MetodoFicha): string {
  const frontmatter: Record<string, unknown> = {
    name: ficha.slug,
    type: "knowledge",
    kind: ficha.kind,
    description: ficha.description ?? "",
    sources: ficha.sources,
    ...(ficha.visual_artifact_path ? { "visual-artifact": ficha.visual_artifact_path } : {}),
    modes: ficha.modes,
  };
  const corpo = ficha.body?.trim() || `# ${ficha.name}\n\n${ficha.description ?? ""}`.trim();
  return `---\n${stringifyYaml(frontmatter).trimEnd()}\n---\n\n${corpo}\n`;
}
