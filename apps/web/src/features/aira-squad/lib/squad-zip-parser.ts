import { unzipSync } from "fflate";
import type { AgentArchetype } from "../types";

export interface ZipSquadInfo {
  name: string;
  mission: string;
  leadTitle: string;
  memberSlugs: Array<{ agent: string; role: string }>;
}

export interface ZipExpertInfo {
  id: string;
  slug: string;
  name: string;
  role: string;
  description: string;
  archetype?: AgentArchetype;
}

export interface ZipParseResult {
  squad: ZipSquadInfo;
  experts: ZipExpertInfo[];
}

export function parseSquadZip(buffer: Uint8Array): ZipParseResult {
  const files = unzipSync(buffer);
  const decode = (b: Uint8Array) => new TextDecoder().decode(b);

  const paths = Object.keys(files);

  const teamPath = paths.find((p) =>
    /(?:^|\/)teams\/[^/]+\/team\.md$/.test(p),
  );
  if (!teamPath) throw new Error("team.md não encontrado no ZIP");

  const squad = parseTeamMd(decode(files[teamPath]));

  const agentPaths = paths.filter((p) =>
    /(?:^|\/)library\/agents\/[^/]+\.md$/.test(p),
  );
  const experts = agentPaths
    .map((p) => parseAgentMd(decode(files[p])))
    .filter((e): e is ZipExpertInfo => e !== null);

  return { squad, experts };
}

// ── Extratores de frontmatter (regex sobre escalares YAML simples) ──────────

function extractScalar(content: string, key: string): string | undefined {
  const m = content.match(
    new RegExp(`(?:^|\\n)${key}:\\s*["']?([^"'\\n]+)["']?`),
  );
  return m?.[1]?.trim();
}

// Exportada só para o teste de guarda de ReDoS: o teste precisa medir ESTA
// função, não uma cópia do regex — cópia continua verde se o código mudar.
export function extractOrchestratorTitle(content: string): string {
  // `\s` inclui `\n`, então `\s*\n\s+` dava ao motor várias formas de casar o
  // mesmo trecho — custo quadrático (typescript:S5852, 79ms para 8k). As classes
  // `[ \t]` restringem ao espaço horizontal e o `(?:[ \t]*\n)*` preserva o
  // suporte a linha em branco entre `orchestrator:` e `title:`.
  const m = content.match(
    /\norchestrator:[ \t]*\n(?:[ \t]*\n)*[ \t]+title:[ \t]*["']?([^"'\n]+)["']?/,
  );
  return m?.[1]?.trim() ?? "Orquestrador";
}

// Exportada pelo mesmo motivo de `extractOrchestratorTitle`.
export function extractMembers(
  content: string,
): Array<{ agent: string; role: string }> {
  const block = content.match(/\nmembers:\n([\s\S]*?)(?=\n\w|\n---)/);
  if (!block) return [];
  const items: Array<{ agent: string; role: string }> = [];
  // Mesma causa do regex acima: `\s*\n\s+` é ambíguo porque `\s` casa `\n`.
  // Medido em 384ms para 16k `\n` — este NÃO tinha reagido ao primeiro input de
  // ataque que testei, e só se revelou com o input certo.
  for (const m of block[1].matchAll(
    /- agent:[ \t]*(\S+)[ \t]*\n(?:[ \t]*\n)*[ \t]+role:[ \t]*(\S+)/g,
  )) {
    items.push({ agent: m[1], role: m[2] });
  }
  return items;
}

function parseTeamMd(content: string): ZipSquadInfo {
  const name = extractScalar(content, "name") ?? "squad-sem-nome";
  const leadTitle = extractOrchestratorTitle(content);
  const memberSlugs = extractMembers(content);
  return { name, mission: "", leadTitle, memberSlugs };
}

function parseAgentMd(content: string): ZipExpertInfo | null {
  const slug = extractScalar(content, "name");
  if (!slug) return null;

  const archetype = extractScalar(content, "archetype") as
    | AgentArchetype
    | undefined;

  const description = extractScalar(content, "description") ?? "";

  // Tenta extrair papel da seção "## Sua lente" → "**Você representa**: …"
  const lensMatch = content.match(
    /##\s*Sua lente[\s\S]*?\*\*Você[^*]+\*\*:\s*([^\n]+)/,
  );
  const role = lensMatch?.[1]?.replaceAll("**", "").trim() ?? toDisplayName(slug);

  return { id: slug, slug, name: toDisplayName(slug), role, description, archetype };
}

/** "pesquisador-de-design" → "Pesquisador De Design" */
function toDisplayName(slug: string): string {
  return slug
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
