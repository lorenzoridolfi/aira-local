/**
 * Cadeado das 6 correções de `typescript:S5852` (backtracking super-linear).
 *
 * POR QUE ESTE ARQUIVO EXISTE: sem uma guarda de tempo, um "simplifica esse
 * regex" futuro reintroduz o custo quadrático em silêncio — nenhum teste de
 * comportamento percebe, porque a SAÍDA continua correta; só o tempo muda.
 *
 * Cada teste chama a FUNÇÃO REAL, nunca uma cópia do regex: cópia continua
 * verde depois que o código de produção mudou, que é o pior tipo de teste.
 *
 * ⚠️ ARMADILHA DE MEDIÇÃO: a entrada de ataque não pode começar pelo caractere
 * repetido. Com `-----…X` a alternativa casa no offset 0 e o motor sai de
 * imediato — parece linear e não é. Todas as entradas abaixo foram construídas
 * para NÃO casar, que é quando o motor retrocede.
 *
 * Os tempos "antes" citados foram medidos com Node 24.15 no código anterior.
 */
import { describe, expect, it } from "vitest";

import { hasMarkdownLink } from "@/components/ui/minimal-tiptap/extensions/markdown-paste/markdown-paste";
import { base64MimeType } from "@/components/ui/minimal-tiptap/utils";
import { sanitizeErrorMessage } from "@/features/admin/hooks/use-tenant-overview";
import {
  extractMembers,
  extractOrchestratorTitle,
} from "@/features/aira-squad/lib/squad-zip-parser";
import { trimTrailingSlashes } from "@/lib/slugify";

/** Teto generoso: as correções rodam em <1ms; o quadrático levava 10²-10³ms. */
const LIMITE_MS = 100;
const N = 8000;

function levaMenosQue(limite: number, fn: () => unknown): number {
  const inicio = performance.now();
  fn();
  const decorrido = performance.now() - inicio;
  expect(decorrido).toBeLessThan(limite);
  return decorrido;
}

describe("guardas de ReDoS", () => {
  it("hasMarkdownLink — 880ms antes, com `](` repetido", () => {
    levaMenosQue(LIMITE_MS, () => hasMarkdownLink(`[${"](".repeat(N)}x`));
  });

  it("hasMarkdownLink — 370ms antes, com `[` repetido", () => {
    levaMenosQue(LIMITE_MS, () => hasMarkdownLink(`${"[".repeat(N)}x`));
  });

  it("sanitizeErrorMessage — 89ms antes, com bloco de espaços sem `at`", () => {
    levaMenosQue(LIMITE_MS, () => sanitizeErrorMessage(`x${" ".repeat(N)}a`));
  });

  it("extractOrchestratorTitle — 79ms antes, com `\\n` repetido", () => {
    levaMenosQue(LIMITE_MS, () =>
      extractOrchestratorTitle(`\norchestrator:${"\n".repeat(N)}x`),
    );
  });

  it("extractMembers — 384ms antes; só reagiu ao input de ataque certo", () => {
    levaMenosQue(LIMITE_MS, () =>
      extractMembers(`- agent:x${"\n".repeat(N)}`),
    );
  });

  it("base64MimeType — 327ms antes, com mime longo e sem vírgula", () => {
    levaMenosQue(LIMITE_MS, () =>
      base64MimeType(`data:${"a".repeat(N)}/${"b".repeat(N)}`),
    );
  });

  it("trimTrailingSlashes — 53ms antes, com barras que não terminam a string", () => {
    levaMenosQue(LIMITE_MS, () => trimTrailingSlashes(`${"/".repeat(N)}x`));
  });
});

describe("equivalência — as correções não mudaram a saída", () => {
  // A tabela foi escrita olhando o regex ANTIGO. Derivá-la do novo faria o
  // teste concordar consigo mesmo.
  it.each([
    ["[a](b)", true],
    ["[texto](http://x.com/y?z=1)", true],
    ["antes [a](b) depois", true],
    ["a[b](c)d", true],
    ["[a[b]](c)", true], // colchete aninhado: o `.+` do original casava
    ["[a](b(c))", true],
    ["[](b)", false], // o `.+` exigia ao menos um caractere
    ["[a]()", false],
    ["[a\nb](c)", false], // `.` não cruzava linha
    ["[a](b\nc)", false],
    ["sem link", false],
    ["[a]", false],
  ])("hasMarkdownLink(%j) === %s", (entrada, esperado) => {
    expect(hasMarkdownLink(entrada)).toBe(esperado);
  });

  it.each([
    ["Erro X\n    at foo (bar.js:1)", "Erro X"],
    ["Erro\n  at a\n  at b", "Erro"],
    ["sem stack", "sem stack"],
    ["cat attack", "cat attack"],
  ])("sanitizeErrorMessage(%j)", (entrada, esperado) => {
    expect(sanitizeErrorMessage(entrada)).toBe(esperado);
  });

  it.each([
    ["data:image/png;base64,AAAA", "image/png"],
    ["data:image/svg+xml;base64,PHN2Zz4=", "image/svg+xml"],
    ["data:text/plain,oi", "text/plain"],
    ["data:application/vnd.ms-excel;base64,QQ==", "application/vnd.ms-excel"],
    ["data:image/png", "unknown"],
    ["não é data uri", "unknown"],
  ])("base64MimeType(%j) === %s", (entrada, esperado) => {
    expect(base64MimeType(entrada)).toBe(esperado);
  });

  it.each([
    ["\norchestrator:\n  title: Facilitador\n", "Facilitador"],
    ['\norchestrator:\n  title: "Com Aspas"\n', "Com Aspas"],
    ["\norchestrator:\n\n  title: Linha em branco\n", "Linha em branco"],
    ["\norchestrator:\n  name: sem title\n", "Orquestrador"],
  ])("extractOrchestratorTitle(%j) === %s", (entrada, esperado) => {
    expect(extractOrchestratorTitle(entrada)).toBe(esperado);
  });

  it("extractMembers preserva os pares agent/role, inclusive com linha em branco", () => {
    expect(extractMembers("\nmembers:\n- agent:a\n  role:b\n---")).toEqual([
      { agent: "a", role: "b" },
    ]);
    expect(extractMembers("\nmembers:\n- agent:x\n\n  role:y\n---")).toEqual([
      { agent: "x", role: "y" },
    ]);
  });

  it.each([
    ["/settings/", "/settings"],
    ["/settings//", "/settings"],
    ["/settings", "/settings"],
    ["/a//b/", "/a//b"],
    ["///", ""],
    ["", ""],
  ])("trimTrailingSlashes(%j) === %j", (entrada, esperado) => {
    expect(trimTrailingSlashes(entrada)).toBe(esperado);
  });
});
