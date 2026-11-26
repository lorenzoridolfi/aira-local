/**
 * A FORMA DE AUTORIA dos documentos do compor — a fase e o manifesto do squad
 * como o autor os escreve em `crew_data/`. É o texto que a aba Code mostra.
 *
 * Este módulo responde a UMA pergunta: quais chaves, em que ordem, com que
 * nomes. Quem monta os arquivos (pasta, caminho, âncora de linha) e quem lê o
 * texto de volta é `corpus-files.ts` — aqui só se emite.
 *
 * O que importa:
 *
 *  - ordem de chaves ESTÁVEL e igual à do `RecipePhaseDoc` — o autor reconhece
 *    o documento dele, e diff mental entre duas fases funciona;
 *  - omitir o que o autor não escreveu (null / vazio), como no arquivo real —
 *    um `variant: null` inventado deixaria de ser "a fase na forma de autoria";
 *  - `hitl: false` também é omitido: é o default do modelo, não uma escolha;
 *  - **round-trip**: desde que a aba Code edita, `parse(emitir(x))` tem de
 *    devolver `x`. É isso que obriga as aspas de `escalar` e o bloco literal de
 *    `blocoDeTexto` — sem elas `true` voltava booleano, e um `|-` dobrado
 *    ganhava quebras de linha que ninguém escreveu.
 */

import type {
  PhaseSpec,
  PhaseSpecFields,
  PhaseSpecInject,
  StudioSquad,
} from "./studio-types";

/** Par chave→valor na ordem de autoria. Valor vazio é omitido na emissão. */
export type ParYaml = readonly [string, unknown];

/** Ordem de autoria das chaves da fase (as 18 da tela 4), com os NOMES DO
    ARQUIVO: `units_from`, não `unitsFrom`. */
const ORDEM_DA_FASE: readonly (readonly [string, keyof PhaseSpec])[] = [
  ["name", "name"],
  ["primitive", "primitive"],
  ["variant", "variant"],
  ["participants", "participants"],
  // N2.1: `task` (da fase) antes de `tasks` (nuances por assento).
  ["task", "task"],
  ["tasks", "tasks"],
  ["rounds", "rounds"],
  ["slots", "slots"],
  ["gate", "gate"],
  ["hitl", "hitl"],
  ["participation", "participation"],
  ["gate_required", "gateRequired"],
  ["fields", "fields"],
  ["artifact", "artifact"],
  ["inject", "inject"],
  ["budget", "budget"],
  ["units", "units"],
  ["unit", "unit"],
  ["units_from", "unitsFrom"],
  ["consolidate", "consolidate"],
  ["rationale", "rationale"],
];

function vazio(valor: unknown): boolean {
  if (valor === null || valor === undefined) return true;
  if (Array.isArray(valor)) return valor.length === 0;
  if (typeof valor === "object") return Object.keys(valor as object).length === 0;
  // String vazia é chave NÃO escrita: o manifesto de um squad sem `context`
  // não tem a linha `context:` — tinha, e ela aparecia pelada no documento.
  if (typeof valor === "string") return valor.trim() === "";
  return false;
}

/** Acima disto a string vira bloco (`>-`): numa linha só ela sai da tela, e
    caber na tela é a única função desta vista. */
const LARGURA = 80;

/** Primeira linha de um escalar de bloco — o resto do valor vem abaixo dela. */
const MARCADOR_DE_BLOCO = /^[|>][-+]?$/;

/**
 * Strings que o YAML releria como OUTRA coisa. Sem aspas aqui, o round-trip da
 * aba Code devolvia `true` como booleano, `2026-09-01` como data, `- x` como
 * item de lista e `sim: claro` como mapa.
 */
const AMBIGUA =
  /^$|^\s|\s$|^[-?:,[\]{}#&*!|>'"%@`]|:(?:\s|$)|\s#|^(?:true|false|null|yes|no|on|off|~)$/i;

/** Quebra de linha e afins só sobrevivem entre aspas. Por comparação, e não por
    classe de regex, para o próprio fonte não carregar bytes de controle. */
const temControle = (v: string): boolean => [...v].some((c) => c < " ");

/**
 * DENTRO de `[a, b]` a régua é outra: em contexto de fluxo o YAML não deixa um
 * escalar simples conter `[ ] { } ,`. Fora dele deixa — e é por isso que
 * `readout_block: conceitos[].score` vive sem aspas no corpus, mas
 * `readout_block: [decisao, conceitos[].score]` precisa delas.
 */
const AMBIGUA_EM_FLUXO = /[[\]{},]/;

const numerica = (v: string) => v.trim() !== "" && !Number.isNaN(Number(v));

function escalar(valor: unknown, emFluxo = false): string {
  if (typeof valor === "string") {
    const precisaAspas =
      AMBIGUA.test(valor) ||
      numerica(valor) ||
      temControle(valor) ||
      (emFluxo && AMBIGUA_EM_FLUXO.test(valor));
    // Aspas duplas via JSON: o escape do JSON é subconjunto do YAML de aspas
    // duplas, então o que sai daqui volta idêntico pelo parser.
    return precisaAspas ? JSON.stringify(valor) : valor;
  }
  if (valor === null) return "null";
  return String(valor);
}

/** Quebra em palavras na largura do documento. O texto JÁ chegou numa linha só
    (o `>-` do arquivo dobra ao parsear), então quebrar aqui não inventa forma:
    devolve a que o autor via. */
function dobra(texto: string, indent: string): string[] {
  const out: string[] = [];
  for (const paragrafo of texto.split("\n")) {
    let linha = "";
    for (const palavra of paragrafo.split(/\s+/).filter(Boolean)) {
      if (linha && linha.length + 1 + palavra.length > LARGURA) {
        out.push(indent + linha);
        linha = palavra;
      } else {
        linha = linha ? `${linha} ${palavra}` : palavra;
      }
    }
    out.push(indent + linha);
  }
  return out;
}

/**
 * Texto longo como bloco. Dobrar (`>-`) só quando dobrar é REVERSÍVEL: o
 * parser junta as linhas por UM espaço, então espaço duplo, tab ou borda em
 * branco voltariam diferentes do que o autor escreveu. O resto sai literal
 * (`|-`), uma linha do texto por linha do arquivo.
 */
function blocoDeTexto(valor: string, indent: string): string[] {
  const dobravel = !valor.includes("\n") && valor.trim() === valor && !/ {2,}|\t/.test(valor);
  if (dobravel) return [">-", ...dobra(valor, indent)];

  // Primeira linha indentada exigiria indicador explícito (`|2-`) para o parser
  // saber onde o bloco começa; aspas duplas dizem a mesma coisa sem o truque.
  // Duas quebras no fim também não têm forma de bloco que as preserve.
  if (/^\s/.test(valor) || valor.endsWith("\n\n")) return [JSON.stringify(valor)];

  // `|-` corta o \n final; `|` guarda exatamente um.
  const guardaFinal = valor.endsWith("\n");
  const corpo = (guardaFinal ? valor.slice(0, -1) : valor)
    .split("\n")
    .map((l) => (l === "" ? "" : indent + l));
  return [guardaFinal ? "|" : "|-", ...corpo];
}

/** Emite `chave: valor` ou `chave:` + bloco, conforme o valor caiba na linha.
    O marcador de bloco (`>-`) também mora na primeira linha — daí a checagem
    ser "a primeira linha já vem indentada?" e não "tem uma linha só?". */
function emite(out: string[], indent: string, chave: string, sub: string[]) {
  /* Sub-bloco sem NENHUMA linha: a chave existia, mas tudo dentro dela era
     vazio — `tasks: { panelist: "" }` quando se apaga o texto do último
     assento, `inject` com todas as chaves nulas. Escrever `chave:` pelada
     mudaria o dado (o parser leria `null`), e escrever `sub[0]` estourava a
     página inteira: o documento é derivado a cada tecla, então o erro subia
     pelo ErrorBoundary e levava a tela junto. Omitir é o que o emissor já faz
     com vazio em todos os outros caminhos. */
  if (sub.length === 0) return;
  if (!sub[0].startsWith(indent + "  ")) {
    out.push(`${indent}${chave}: ${sub[0]}`, ...sub.slice(1));
  } else {
    out.push(`${indent}${chave}:`, ...sub);
  }
}

function linhas(valor: unknown, indent: string): string[] {
  if (Array.isArray(valor)) {
    // Lista curta de escalares fica inline, como o autor escreve ([0, 2]).
    // Lista de FRASES (posture) não cabe assim e cai no caminho de baixo, que
    // dá uma linha a cada item — e dobra a frase que não couber.
    if (valor.every((v) => typeof v !== "object" || v === null)) {
      const inline = valor.map((v) => escalar(v, true)).join(", ");
      if (inline.length <= 60) return [`[${inline}]`];
    }
    return valor.flatMap((v) => {
      const sub = linhas(v, indent + "  ");
      // Bloco (`>-`/`|-`) COMO ITEM: o conteúdo de um escalar de bloco tem de
      // ficar mais indentado que o nó, e o nó começa depois do "- " — sem os
      // dois espaços a mais o YAML sai inválido. É o caso de `posture:` e das
      // frases longas de `rounds:`, que o corpus real tem.
      const corpo = MARCADOR_DE_BLOCO.test(sub[0])
        ? sub.map((l, i) => (i === 0 ? l : `  ${l}`))
        : sub;
      return [`${indent}- ${corpo[0].trimStart()}`, ...corpo.slice(1)];
    });
  }
  if (valor !== null && typeof valor === "object") {
    const out: string[] = [];
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (vazio(v)) continue;
      emite(out, indent, k, linhas(v, indent + "  "));
    }
    return out;
  }
  if (typeof valor === "string" && (valor.length > LARGURA || valor.includes("\n"))) {
    return blocoDeTexto(valor, indent);
  }
  return [escalar(valor)];
}

/**
 * Emite os pares na ordem dada, omitindo o que o autor não escreveu.
 *
 * É a única porta de emissão do módulo: `corpus-files.ts` chama par a par para
 * saber em que linha cada chave caiu — é assim que a árvore ancora no código.
 */
export function emitirPares(pares: readonly ParYaml[], indent = ""): string[] {
  const out: string[] = [];
  for (const [chave, valor] of pares) {
    if (vazio(valor)) continue;
    emite(out, indent, chave, linhas(valor, indent + "  "));
  }
  return out;
}

/** Um item de lista (`- chave: valor`) com o corpo indentado sob ele. */
export function itemDeLista(pares: readonly ParYaml[], indent = "  "): string[] {
  const corpo = emitirPares(pares, `${indent}  `);
  if (corpo.length === 0) return [];
  return [`${indent}- ${corpo[0].slice(indent.length + 2)}`, ...corpo.slice(1)];
}

function camposDaFase(f: PhaseSpecFields | null): Record<string, unknown> | null {
  if (!f) return null;
  return {
    notes: f.notes,
    example: f.example,
    per_unit: f.perUnit,
    phase_level: f.phaseLevel,
    readout_block: f.readoutBlock,
  };
}

function injecaoDaFase(i: PhaseSpecInject | null): Record<string, unknown> | null {
  if (!i) return null;
  return {
    dossier: i.dossier,
    methods: i.methods,
    record: i.record,
    direct: i.direct,
    prior: i.prior,
    lens: i.lens,
    /* Só quando ligada: a fase que nunca a tocou não ganha a chave no arquivo.
       `true` sai como está; o mapa de quem busca sai como LISTA (`[slug,
       {slug: pergunta}]`), porque `vazio` omitiria `{slug: ""}` e perderia quem
       busca sem pergunta (21/10, `busca-na-web.ts`). */
    ...(i.web === true
      ? { web: true }
      : i.web && typeof i.web === "object" && Object.keys(i.web).length > 0
        ? { web: paraOArquivo(i.web) }
        : {}),
  };
}

/** A fase na forma de autoria, chave a chave. Sem `id`: dentro da receita ele é
    o primeiro par do item de lista, e quem o põe lá é `corpus-files`. */
import { paraOArquivo } from "../compose/sections/busca-na-web";

export function paresDaFase(spec: PhaseSpec): ParYaml[] {
  return ORDEM_DA_FASE.map(([chave, campo]): ParYaml => {
    if (chave === "hitl") return [chave, spec.hitl === true ? true : null];
    if (chave === "fields") return [chave, camposDaFase(spec.fields)];
    if (chave === "inject") return [chave, injecaoDaFase(spec.inject)];
    return [chave, spec[campo]];
  });
}

/** Os membros na ordem do arquivo — `ordinal` é posição, não conteúdo. */
export function paresDosMembros(squad: StudioSquad): ParYaml[][] {
  return [...squad.members]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((m): ParYaml[] => [
      ["role", m.role],
      ["agent", m.agentSlug],
      ...(m.dossierSlug ? ([["dossier", m.dossierSlug]] as ParYaml[]) : []),
      // N2.2/N2.3: motor do especialista e sustentação — só quando declarados.
      ...(m.model ? ([["model", m.model]] as ParYaml[]) : []),
      ...(m.sustain ? ([["sustain", m.sustain]] as ParYaml[]) : []),
    ]);
}

/**
 * O manifesto na forma de autoria — como o autor o escreve em
 * `crew_data/squads/<slug>.yaml`. Daí as chaves saírem em snake_case e o
 * `recipeSlug` do front virar `recipe`: a vista é o ARQUIVO, não o tipo do
 * front. `lifecycle` só aparece em rascunho (publicado é o default do modelo),
 * e o bloco `quality_gate` some inteiro quando nada foi declarado — é o
 * tri-estado do gate: null não é `enabled: false`.
 */
export function paresDoManifesto(squad: StudioSquad): ParYaml[] {
  const gate = {
    enabled: squad.qualityGate.enabled,
    rubric: squad.qualityGate.rubric,
    grounding: squad.qualityGate.grounding,
    judge_model: squad.qualityGate.judgeModel,
    samples: squad.qualityGate.samples,
  };
  const temGate = Object.values(gate).some((v) => v !== null && v !== undefined);

  return [
    ["name", squad.name],
    ["recipe", squad.recipeSlug],
    ["description", squad.description],
    ["lifecycle", squad.lifecycle === "draft" ? "draft" : null],
    ["language", squad.language],
    ["orchestrator", squad.orchestratorTitle ? { title: squad.orchestratorTitle } : null],
    ["context", squad.context],
    // N2.7 + N2.4/N2.5: só saem quando declarados (o `vazio` corta null/"").
    ["context_strategic", squad.contextStrategic ?? null],
    ["validation_state", squad.validationState ?? null],
    ["scope", squad.scope ?? null],
    ["owner", squad.owner ?? null],
    ["origin_slug", squad.originSlug ?? null],
    ["origin_revision", squad.originRevision ?? null],
    ["posture", squad.posture],
    ["members", paresDosMembros(squad).map((pares) => Object.fromEntries(pares))],
    ["synthesizer", squad.synthesizerAgent],
    // A escolha de componentes do entregável (07/09) — só sai quando declarada.
    // O template do squad (10/09, noite): só sai quando o squad o declarou; sem
    // a linha, vale o da receita, como sempre valeu.
    ["deliverable_template", squad.deliverableTemplate ?? null],
    ["deliverable_modules", squad.deliverableModules ?? []],
    // As abas do entregável (10/09, noite): o que vai virar `entregavel.abas:`
    // no squad.yaml. Só sai quando o squad as possui.
    [
      "deliverable_tabs",
      (squad.deliverableTabs ?? []).map((a) => ({ value: a.value, label: a.label, modules: a.modulos })),
    ],
    ["quality_gate", temGate ? gate : null],
    // A busca na web do squad (spec 2026-10-19 §10.4.1, 21/10): o padrão das
    // fases novas (`leitura_padrao.web` no corpus) e a política de fonte
    // (`politica_de_fonte`). Só saem quando declarados: `web` só em `true`,
    // `domains` só com algum site, `cite_url` só em `true`.
    ["inject_default", squad.webByDefault === true ? { web: true } : null],
    [
      "source_policy",
      {
        domains: squad.sourcePolicy?.domains ?? [],
        cite_url: squad.sourcePolicy?.citeUrl === true ? true : null,
      },
    ],
  ];
}

/** O documento da fase, na ordem de autoria, sem as chaves não escritas. */
export function phaseSpecToYaml(spec: PhaseSpec): string {
  return emitirPares(paresDaFase(spec)).join("\n");
}

/** O manifesto do squad, na forma do arquivo. */
export function squadToYaml(squad: StudioSquad): string {
  return emitirPares(paresDoManifesto(squad)).join("\n");
}
