import {
  Frame,
  Merge,
  MessageCircleQuestion,
  Repeat,
  Rows3,
  UserRoundCheck,
  Waypoints,
  Workflow,
} from "lucide-react";
import {
  primitiveFamily as canonicalFamily,
  PRIMITIVA_DA_TRIAGEM,
} from "../lib/studio-types";

/**
 * As FORMAS DE INTERAÇÃO de uma fase — o vocabulário do PRD §4.1, que é o que
 * a tela mostra: nome em português, ícone e a lista do que se pode escolher.
 *
 * A tela fala a FAMÍLIA, não o slug. Não é escolha desta camada: está escrito
 * no motor desde a N2.9 (`v2/engine/models.py`) — "o PRD define SEIS
 * primitivas; o corpus usa OITO slugs internos, todos especializações de três
 * delas. A UI fala a família; o motor mapeia". Até 2026-09-04 esta tela
 * oferecia os oito slugs, que é a camada de baixo.
 *
 * O PREÇO disso, e por que `slugParaFamilia` existe: o motor lê o SLUG, não a
 * família. A tarefa padrão da fase, a unidade de registro, o teto por unidade e
 * o mapa do entregável são todos chaveados por slug (`_GENERIC_TASK`,
 * `deliverable.py`, `if prim == "round-robin"`). Gravar `primitive: fanout` por
 * cima de `anonymous-peer-review` passaria no `primitive_family` e perderia
 * tudo isso em silêncio. Por isso escolher a família que a fase JÁ TEM não
 * escreve nada, e trocar de família escreve um slug real do corpus.
 *
 * O que NÃO se oferece hoje, por decisão do usuário em 2026-09-04:
 *
 * · `elicit` — "parece outra funcionalidade; entrar no bolo de squad complica".
 *   O motor já dizia o mesmo: elicit não tem slug interno, porque escutar a
 *   pessoa é `participation`, e não primitiva. O campo "Sua participação nesta
 *   fase" é onde isso vive.
 * · `rounds` — testada, e cara: "gerava sessões longas e caras e não pareciam
 *   melhores no resultado". O PRD §6.8 diz a mesma coisa por outro caminho
 *   ("debate que não paga o que custa"; quem quer independência usa `fanout`).
 * · `pipeline` e `consult` — o motor não tem slug para elas (Onda E). Oferecer
 *   o que não roda seria prometer o que a tela não entrega.
 *
 * As duas que ficam são as que o corpus roda de verdade: 22 fases `fanout` e 20
 * `converge` das 53. As outras 9 `fanout` são triagens e as 2 restantes,
 * `round-robin`. E a fase que já É de uma forma de v2 continua mostrando a
 * dela — tirar da lista faria a troca ser um caminho só de ida.
 *
 * **A forma é a INTENÇÃO, não a execução** (2026-09-15). O motor usa a família
 * para o prompt — o `mode` decide se a fase abre (registra sem decidir) ou fecha
 * (pode decidir) —, mas quem roda em paralelo sai da primitiva e de quem senta
 * (`phase-execution.ts`). "Convergir" com cinco agentes roda cinco lentes ao
 * mesmo tempo. Por isso a tela diz as duas coisas: o nome e o tooltip da forma
 * (`FAMILY_HINT`) e, embaixo, como a fase roda na sessão.
 *
 * **A triagem não é forma de interação.** `frame-challenge` é `fanout` no mapa
 * do motor, porque o modo dele é abrir, mas roda só com o orquestrador. Onde a
 * tela mostra a forma de uma fase, a triagem diz "Triagem", com desenho
 * próprio: dizer "Em paralelo, sem se ver" dela era descrever o que não
 * acontece. Mover o slug para `converge` não servia: o modo dele não é de
 * convergência, e a triagem viraria síntese no `blocoDaFase`.
 */

export type PrimitiveFamily =
  | "elicit"
  | "fanout"
  | "converge"
  | "rounds"
  | "pipeline"
  | "consult";

/**
 * primitiva → família canônica do PRD; desconhecida cai em "pipeline".
 *
 * O fallback serve a quem PERGUNTA pela família (o `phase-module`, que decide
 * se a fase abre em raias). Quem MOSTRA a forma na tela usa `formaLabel` /
 * `formaIcon`, que não fingem conhecer um slug que não conhecem.
 */
export function primitiveFamily(primitive: string): PrimitiveFamily {
  const f = canonicalFamily(primitive);
  return (f || "pipeline") as PrimitiveFamily;
}

/** Os nomes vêm do PRD §4.1, encurtados para caber num campo. */
export const FAMILY_LABEL: Record<PrimitiveFamily, string> = {
  elicit: "Escutar você",
  fanout: "Em paralelo, sem se ver",
  converge: "Convergir",
  rounds: "Em turnos",
  pipeline: "Em cadeia",
  consult: "Consultar um só",
};

/**
 * O que cada forma PRETENDE, no tooltip do segmento (usuário, 2026-09-15: "adicione
 * tooltips nesses buttons pra ficar mais claro o que é"). Uma frase, sem repetir
 * o nome, que já está visível no segmento.
 *
 * `fanout` e `converge` dizem abrir e fechar, que é a diferença que o motor honra
 * de fato: o `mode` da primitiva decide se a fase registra ou pode decidir. Quantos
 * agentes rodam juntos NÃO está aqui — isso é execução, e fica na frase debaixo do
 * grupo, que muda com quem senta.
 */
export const FAMILY_HINT: Record<PrimitiveFamily, string> = {
  elicit: "O squad pergunta a você, e a resposta vira material da fase.",
  fanout: "Abre o leque: cada agente contribui sozinho, sem ver os outros e sem decidir.",
  converge: "Fecha o leque: agrupa, pontua ou decide a partir do que as fases anteriores trouxeram.",
  rounds: "Cada agente fala na sua vez, lendo o que os anteriores disseram.",
  pipeline: "Cada agente recebe o que o anterior produziu e passa adiante.",
  consult: "Um agente só responde, escolhido para esta pergunta.",
};

/** Como a triagem aparece onde a tela mostra a forma de uma fase. */
export const TRIAGEM_LABEL = "Triagem";

/** O tipo de um ícone do lucide. A lib não exporta o alias, então ele sai de
    um dos ícones — é o mesmo jeito que o `FaseNode` já usava (`typeof Expand`). */
export type FormIcon = typeof Rows3;

/**
 * Um desenho por FORMA, do lucide como o resto do produto. Cada um diz o que
 * aquela forma faz de diferente: as raias que correm lado a lado; muitos
 * virando um; a vez que volta; o produto que passa adiante; a escolha de uma
 * pessoa só. `elicit` guarda o seu para o caso de um corpus declarar a família
 * — a lista não a oferece.
 */
export const FAMILY_ICON: Record<PrimitiveFamily, FormIcon> = {
  elicit: MessageCircleQuestion,
  fanout: Rows3,
  converge: Merge,
  rounds: Repeat,
  pipeline: Workflow,
  consult: UserRoundCheck,
};

/** O desenho de quando não se sabe: um grafo genérico, que diz "é uma forma de
    interação" sem mentir sobre qual. */
const ICONE_DESCONHECIDA: FormIcon = Waypoints;

/** O desenho da triagem: a moldura de quem enquadra o desafio. Nenhuma forma usa
    o mesmo, e a coroa do orquestrador, que fica ao lado dele na fila do plano,
    também não. */
const ICONE_DA_TRIAGEM: FormIcon = Frame;

function ehSlugDaTriagem(primitive: string): boolean {
  return (primitive || "").trim().toLowerCase() === PRIMITIVA_DA_TRIAGEM;
}

/** A ordem em que as formas aparecem — a do PRD, sem `elicit`, que fecha. */
const ORDEM: readonly PrimitiveFamily[] = [
  "fanout",
  "converge",
  "rounds",
  "pipeline",
  "consult",
  "elicit",
];

/** As que se pode escolher hoje (v1). Ver a nota do módulo. */
export const FAMILIAS_V1: readonly PrimitiveFamily[] = ["fanout", "converge"];

/**
 * O slug que uma família escreve quando a fase muda de forma — o mais comum do
 * corpus em cada uma (13 `parallel-inquiry`, 9 `synthesis`, e `round-robin` é a
 * única de `rounds`). `pipeline` e `consult` não têm slug: o motor ainda não as
 * roda, e por isso também não estão na v1.
 */
const SLUG_PADRAO: Partial<Record<PrimitiveFamily, string>> = {
  fanout: "parallel-inquiry",
  converge: "synthesis",
  rounds: "round-robin",
};

/** As formas que esta fase pode assumir: as da v1 mais a dela, quando for outra. */
export function formasOferecidas(primitive: string): PrimitiveFamily[] {
  const atual = primitiveFamily(primitive);
  return ORDEM.filter((f) => FAMILIAS_V1.includes(f) || f === atual);
}

/**
 * O slug a gravar ao escolher `familia` — ou `null` quando não há o que gravar:
 * a fase já é dessa forma (e o slug dela é mais específico que a família), ou a
 * família não tem slug no motor.
 */
export function slugParaFamilia(primitive: string, familia: PrimitiveFamily): string | null {
  if (primitiveFamily(primitive) === familia) return null;
  return SLUG_PADRAO[familia] ?? null;
}

/** O nome da forma desta fase. Slug que o mapa não conhece mostra a si mesmo —
    melhor o endereço do corpus do que uma família inventada. A triagem diz
    "Triagem" (ver a nota do módulo). */
export function formaLabel(primitive: string): string {
  if (ehSlugDaTriagem(primitive)) return TRIAGEM_LABEL;
  const f = canonicalFamily(primitive);
  return f ? FAMILY_LABEL[f as PrimitiveFamily] : primitive;
}

/** O desenho da forma desta fase. Slug desconhecido cai no ícone neutro. */
export function formaIcon(primitive: string): FormIcon {
  if (ehSlugDaTriagem(primitive)) return ICONE_DA_TRIAGEM;
  const f = canonicalFamily(primitive);
  return f ? FAMILY_ICON[f as PrimitiveFamily] : ICONE_DESCONHECIDA;
}
