/**
 * Realce de sintaxe do CodeBlock.
 *
 * São tokenizadores de LINHA, não parsers: o bloco é editável e no meio de uma
 * edição o texto está quase sempre inválido — um parser devolveria a tela sem
 * cor a cada tecla. Aqui só se pinta; quem recusa o conteúdo errado é a camada
 * de domínio de quem usa o componente.
 *
 * A paleta são os tokens semânticos do DS, não um tema de editor: chave em
 * `info`, string em `success`, número e constante em `warning`, pontuação e
 * comentário em `muted-foreground`. Nenhuma cor literal mora aqui.
 *
 * ## Cache e identidade
 *
 * `tokenizeCode` devolve a MESMA referência de array para uma linha que não
 * mudou (mesmo texto, mesmo estado de bloco). É isso que deixa o `CodeLine` do
 * `code-block.tsx` — memoizado — desistir do re-render: digitar numa linha de
 * um arquivo de 2000 linhas repinta uma linha, não duas mil.
 */

export type CodeTokenKind =
  | "key"
  | "text"
  | "string"
  | "constant"
  | "number"
  | "punctuation"
  | "comment";

export interface CodeToken {
  /** Trecho literal. A concatenação dos tokens de uma linha é a linha. */
  readonly t: string;
  readonly k: CodeTokenKind;
}

export type CodeLineTokens = readonly CodeToken[];

/** Assinatura de um realce customizado — recebe as linhas, devolve os tokens. */
export type CodeTokenizer = (lines: readonly string[]) => readonly CodeLineTokens[];

export type CodeLanguage = "yaml" | "json" | "markdown" | "plain";

/** Classe utilitária por tipo de token. Só tokens semânticos do DS. */
export const CODE_TOKEN_CLASS: Record<CodeTokenKind, string> = {
  key: "text-info",
  text: "text-foreground",
  string: "text-success",
  constant: "text-warning",
  number: "text-warning",
  punctuation: "text-muted-foreground",
  comment: "text-muted-foreground italic",
};

/** Linha vazia — referência única, para o memo do `CodeLine` sempre acertar. */
const EMPTY: CodeLineTokens = Object.freeze([]);

// ── Cache ─────────────────────────────────────────────────────────────────
/* Chave = linguagem + estado de entrada + texto da linha. Um `clear()` seco ao
   estourar o teto: um LRU de verdade custaria mais do que re-tokenizar. */
const CACHE = new Map<string, unknown>();
const CACHE_MAX = 8000;

function cached<T>(key: string, make: () => T): T {
  const hit = CACHE.get(key);
  if (hit !== undefined) return hit as T;
  const made = make();
  if (CACHE.size >= CACHE_MAX) CACHE.clear();
  CACHE.set(key, made);
  return made;
}

// ── YAML ──────────────────────────────────────────────────────────────────
/** Marcadores de bloco: o que vem embaixo é texto do autor, não YAML. */
const YAML_BLOCK = /^[|>][-+]?\d*$/;
const YAML_CONST = /^(?:true|false|null|~|yes|no|on|off)$/i;
const YAML_KEY = /^(\s*)(- )?([A-Za-z_][\w.-]*)(:)(?=\s|$)(.*)$/;
const YAML_ITEM = /^(\s*)(- )(.*)$/;

/** O miolo já sem recuo nem sobra à direita. */
function yamlCore(v: string): CodeToken[] {
  if (YAML_BLOCK.test(v)) return [{ t: v, k: "punctuation" }];
  if (/^["']/.test(v)) return [{ t: v, k: "string" }];
  if (YAML_CONST.test(v)) return [{ t: v, k: "constant" }];
  if (!Number.isNaN(Number(v))) return [{ t: v, k: "number" }];

  // Lista inline `[a, b, c]`: colchetes e vírgulas são pontuação, o resto vai
  // pelo mesmo caminho dos escalares.
  if (v.startsWith("[") && v.endsWith("]")) {
    const out: CodeToken[] = [{ t: "[", k: "punctuation" }];
    v.slice(1, -1)
      .split(",")
      .forEach((item, i) => {
        if (i > 0) out.push({ t: ",", k: "punctuation" });
        out.push(...yamlScalar(item));
      });
    out.push({ t: "]", k: "punctuation" });
    return out;
  }

  // Comentário à direita do valor (o emissor não escreve, o autor pode).
  const cut = v.search(/\s#/);
  if (cut > 0) return [...yamlCore(v.slice(0, cut)), { t: v.slice(cut), k: "comment" }];

  return [{ t: v, k: "text" }];
}

/** Escalar com recuo e sobra preservados — a soma dos tokens é o texto cru. */
function yamlScalar(raw: string): CodeToken[] {
  const v = raw.trim();
  if (v === "") return raw === "" ? [] : [{ t: raw, k: "text" }];

  const at = raw.indexOf(v);
  const lead = raw.slice(0, at);
  const tail = raw.slice(at + v.length);

  const out: CodeToken[] = [];
  if (lead) out.push({ t: lead, k: "text" });
  out.push(...yamlCore(v));
  if (tail) out.push({ t: tail, k: "text" });
  return out;
}

interface YamlStep {
  readonly tokens: CodeLineTokens;
  /** Recuo do bloco `>-`/`|-` aberto, ou `null`. É o único estado entre linhas. */
  readonly block: number | null;
}

function yamlStep(line: string, block: number | null): YamlStep {
  const indent = line.length - line.trimStart().length;
  const trimmed = line.trim();

  if (block !== null) {
    // Dentro de um bloco literal nada é sintaxe — nem linha em branco fecha.
    if (trimmed === "") return { tokens: EMPTY, block };
    if (indent > block) return { tokens: [{ t: line, k: "text" }], block };
  }

  if (trimmed === "") return { tokens: EMPTY, block: null };
  if (trimmed.startsWith("#")) return { tokens: [{ t: line, k: "comment" }], block: null };
  // As cercas do front matter do `.md`.
  if (trimmed === "---") return { tokens: [{ t: line, k: "punctuation" }], block: null };

  const key = YAML_KEY.exec(line);
  if (key) {
    const [, ind, dash, name, colon, rest] = key;
    const tokens: CodeToken[] = [];
    if (ind) tokens.push({ t: ind, k: "text" });
    if (dash) tokens.push({ t: dash, k: "punctuation" });
    tokens.push({ t: name, k: "key" }, { t: colon, k: "punctuation" }, ...yamlScalar(rest));
    return { tokens, block: YAML_BLOCK.test(rest.trim()) ? indent : null };
  }

  const item = YAML_ITEM.exec(line);
  if (item) {
    const [, ind, dash, rest] = item;
    const tokens: CodeToken[] = [];
    if (ind) tokens.push({ t: ind, k: "text" });
    tokens.push({ t: dash, k: "punctuation" }, ...yamlScalar(rest));
    return { tokens, block: null };
  }

  return { tokens: [{ t: line, k: "text" }], block: null };
}

function tokenizeYaml(lines: readonly string[]): readonly CodeLineTokens[] {
  let block: number | null = null;
  return lines.map((line) => {
    const step = cached<YamlStep>(`y\u0000${block ?? -1}\u0000${line}`, () =>
      yamlStep(line, block),
    );
    block = step.block;
    return step.tokens;
  });
}

// ── JSON ──────────────────────────────────────────────────────────────────
/* JSON não tem string multilinha, então cada linha se tokeniza sozinha — sem
   estado entre elas e com cache trivial. */
const JSON_SCAN =
  /("(?:[^"\\]|\\.)*")\s*(:)|("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|([{}[\],:])/g;

function jsonStep(line: string): CodeLineTokens {
  if (line.trim() === "") return EMPTY;

  const out: CodeToken[] = [];
  let at = 0;
  JSON_SCAN.lastIndex = 0;

  for (let m = JSON_SCAN.exec(line); m !== null; m = JSON_SCAN.exec(line)) {
    const [whole, keyName, colon, str, num, konst, punct] = m;
    if (m.index > at) out.push({ t: line.slice(at, m.index), k: "text" });

    if (keyName !== undefined) {
      out.push({ t: keyName, k: "key" });
      // O que houver entre a chave e os dois-pontos é espaço em branco.
      const gap = whole.slice(keyName.length, whole.length - colon.length);
      if (gap) out.push({ t: gap, k: "text" });
      out.push({ t: colon, k: "punctuation" });
    } else if (str !== undefined) out.push({ t: str, k: "string" });
    else if (num !== undefined) out.push({ t: num, k: "number" });
    else if (konst !== undefined) out.push({ t: konst, k: "constant" });
    else if (punct !== undefined) out.push({ t: punct, k: "punctuation" });

    at = m.index + whole.length;
  }

  if (at < line.length) out.push({ t: line.slice(at), k: "text" });
  return out;
}

function tokenizeJson(lines: readonly string[]): readonly CodeLineTokens[] {
  return lines.map((line) => cached(`j\u0000${line}`, () => jsonStep(line)));
}

// ── Markdown ──────────────────────────────────────────────────────────────
/* O único estado entre linhas é a cerca de código: dentro dela nada é sintaxe
   de markdown. O resto decide-se olhando o começo da linha, como o próprio
   CommonMark faz para blocos. */
const MD_FENCE = /^\s*(?:```|~~~)/;
const MD_HEADING = /^\s{0,3}#{1,6}(?:\s|$)/;
const MD_QUOTE = /^\s{0,3}>/;
const MD_RULE = /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/;
const MD_ITEM = /^(\s*)([-*+]|\d+[.)])(\s+)(.*)$/;

/* Ordem importa: código inline vence ênfase (`**` dentro de crase é literal). */
const MD_INLINE =
  /(`[^`]*`)|(\*\*[^*]+\*\*|__[^_]+__)|(\*[^*\n]+\*|_[^_\n]+_)|(\[[^\]]*\])(\([^)]*\))|(<!--.*?-->)/g;

function markdownInline(text: string): CodeToken[] {
  if (text === "") return [];
  const out: CodeToken[] = [];
  let at = 0;
  MD_INLINE.lastIndex = 0;

  for (let m = MD_INLINE.exec(text); m !== null; m = MD_INLINE.exec(text)) {
    const [whole, code, strong, em, linkLabel, linkHref, html] = m;
    if (m.index > at) out.push({ t: text.slice(at, m.index), k: "text" });

    if (code !== undefined) out.push({ t: code, k: "string" });
    else if (strong !== undefined) out.push({ t: strong, k: "constant" });
    else if (em !== undefined) out.push({ t: em, k: "constant" });
    else if (linkLabel !== undefined) {
      out.push({ t: linkLabel, k: "text" }, { t: linkHref, k: "string" });
    } else if (html !== undefined) out.push({ t: html, k: "comment" });

    at = m.index + whole.length;
  }

  if (at < text.length) out.push({ t: text.slice(at), k: "text" });
  return out;
}

interface MarkdownStep {
  readonly tokens: CodeLineTokens;
  /** Dentro de uma cerca ``` — nada é sintaxe até a próxima cerca. */
  readonly fenced: boolean;
}

function markdownStep(line: string, fenced: boolean): MarkdownStep {
  if (MD_FENCE.test(line)) {
    return { tokens: [{ t: line, k: "punctuation" }], fenced: !fenced };
  }
  if (fenced) {
    return { tokens: line === "" ? EMPTY : [{ t: line, k: "text" }], fenced: true };
  }
  if (line.trim() === "") return { tokens: EMPTY, fenced: false };

  // Título: a linha inteira em cor de chave — é o que dá o esqueleto do doc a
  // quem passa o olho, e é a razão de existir realce num markdown.
  if (MD_HEADING.test(line)) return { tokens: [{ t: line, k: "key" }], fenced: false };
  if (MD_QUOTE.test(line)) return { tokens: [{ t: line, k: "comment" }], fenced: false };
  if (MD_RULE.test(line)) return { tokens: [{ t: line, k: "punctuation" }], fenced: false };

  const item = MD_ITEM.exec(line);
  if (item) {
    const [, indent, marker, gap, rest] = item;
    const tokens: CodeToken[] = [];
    if (indent) tokens.push({ t: indent, k: "text" });
    tokens.push({ t: marker, k: "punctuation" }, { t: gap, k: "text" }, ...markdownInline(rest));
    return { tokens, fenced: false };
  }

  return { tokens: markdownInline(line), fenced: false };
}

function tokenizeMarkdown(lines: readonly string[]): readonly CodeLineTokens[] {
  let fenced = false;
  return lines.map((line) => {
    const step = cached<MarkdownStep>(`m ${fenced ? 1 : 0} ${line}`, () =>
      markdownStep(line, fenced),
    );
    fenced = step.fenced;
    return step.tokens;
  });
}

// ── Plain ─────────────────────────────────────────────────────────────────
function tokenizePlain(lines: readonly string[]): readonly CodeLineTokens[] {
  return lines.map((line) =>
    line === "" ? EMPTY : cached<CodeLineTokens>(`p\u0000${line}`, () => [{ t: line, k: "text" }]),
  );
}

// ── Entrada única ─────────────────────────────────────────────────────────
export function tokenizeCode(
  lines: readonly string[],
  language: CodeLanguage = "plain",
): readonly CodeLineTokens[] {
  if (language === "yaml") return tokenizeYaml(lines);
  if (language === "json") return tokenizeJson(lines);
  if (language === "markdown") return tokenizeMarkdown(lines);
  return tokenizePlain(lines);
}
