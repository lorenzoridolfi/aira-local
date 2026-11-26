import { createAvatar } from "@dicebear/core";
import { openPeeps } from "@dicebear/collection";

interface AvatarOptions {
  seed: string;
  /**
   * Gênero da persona como servido pelo backend — texto livre do LLM, sem
   * canonicalização ("Feminino", "feminino", "F", "Mulher", "Feminino " etc.).
   * Não tipar como união literal: o valor real varia e `generateAvatar`
   * normaliza internamente via {@link isFeminino}.
   */
  sexo: string;
  idade: number;
}

/** Faixa etária derivada da idade — ver {@link faixaEtaria}. */
type Faixa = "jovem" | "adulto" | "senior";

/** Gênero normalizado a partir do texto livre do backend — ver {@link isFeminino}. */
type Genero = "feminino" | "masculino";

/** Tabela indexada por faixa etária. */
type PorFaixa<T> = Readonly<Record<Faixa, T>>;

/** Tabela indexada por gênero e faixa etária. */
type PorGeneroEFaixa<T> = Readonly<Record<Genero, PorFaixa<T>>>;

/**
 * Opções de cabeça (cabelo) do open-peeps.
 * - Feminino: cortes longos/estilizados; sênior ganha as variantes grisalhas.
 * - Masculino: cortes curtos; sênior ganha grisalho e careca.
 */
const HEAD = {
  feminino: {
    jovem: [
      "bangs", "bangs2", "buns", "longCurly", "longBangs",
      "mediumBangs", "mediumBangs2", "twists",
    ],
    adulto: [
      "long", "medium1", "medium2", "medium3", "mediumStraight",
      "bun", "bun2", "cornrows",
    ],
    senior: ["grayBun", "bun", "bun2", "medium1", "medium2"],
  },
  masculino: {
    jovem: [
      "short1", "short2", "short3", "short4", "short5",
      "pomp", "mohawk", "flatTop", "hatBeanie", "hatHip",
    ],
    adulto: [
      "short1", "short2", "short3", "shaved1", "shaved2",
      "flatTop", "flatTopLong", "pomp",
    ],
    senior: ["grayMedium", "grayShort", "noHair1", "noHair2", "noHair3"],
  },
} as const satisfies PorGeneroEFaixa<readonly string[]>;

/** Expressão facial — jovem expressivo, sênior mais calmo. Independe do gênero. */
const FACE = {
  jovem: [
    "smile", "smileBig", "smileLOL", "cheeky", "cute",
    "lovingGrin1", "lovingGrin2", "eatingHappy",
  ],
  adulto: [
    "calm", "smile", "explaining", "driven",
    "serious", "smileTeethGap",
  ],
  senior: ["calm", "old", "solemn", "serious", "blank", "tired"],
} as const satisfies PorFaixa<readonly string[]>;

/** Personas femininas nunca recebem barba (probabilidade 0, lista vazia). */
const SEM_BARBA = [] as const;

/** Barba — só masculino; o estilo acompanha a faixa etária. */
const FACIAL_HAIR = {
  feminino: { jovem: SEM_BARBA, adulto: SEM_BARBA, senior: SEM_BARBA },
  masculino: {
    jovem: ["chin", "moustache1", "moustache2", "goatee1"],
    adulto: [
      "goatee1", "goatee2", "moustache3", "moustache5",
      "moustache7", "full",
    ],
    senior: ["full", "full2", "full3", "full4", "chin"],
  },
} as const satisfies PorGeneroEFaixa<readonly string[]>;

/** Probabilidade de barba — 0 no feminino, crescente com a idade no masculino. */
const FACIAL_HAIR_PROBABILITY = {
  feminino: { jovem: 0, adulto: 0, senior: 0 },
  masculino: { jovem: 20, adulto: 45, senior: 80 },
} as const satisfies PorGeneroEFaixa<number>;

/** Óculos — o catálogo é o mesmo para todos; só a probabilidade varia. */
const ACCESSORIES = [
  "glasses", "glasses2", "glasses3", "glasses4", "glasses5", "sunglasses",
] as const;

/** Probabilidade de óculos — mais provável quanto mais velha a persona. */
const ACCESSORIES_PROBABILITY = {
  jovem: 10,
  adulto: 25,
  senior: 50,
} as const satisfies PorFaixa<number>;

/**
 * Decide se o gênero servido pelo backend é feminino. O backend entrega o
 * campo `genero` cru (texto livre do LLM), então a comparação precisa ser
 * tolerante a caixa, acento e espaços. Espelha a heurística `_genero_norm`
 * do backend: minúsculas, sem acento, e casa marcadores femininos. Qualquer
 * outro valor (incluindo vazio) é tratado como masculino (fallback).
 */
function isFeminino(sexo: string): boolean {
  const s = (sexo ?? "")
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .trim()
    .toLowerCase();
  return s === "f" || s.startsWith("fem") || s.includes("mulher") || s.includes("menina");
}

/** Jovem < 30, adulto de 30 a 50 (inclusive), sênior > 50. */
function faixaEtaria(idade: number): Faixa {
  if (idade < 30) return "jovem";
  if (idade > 50) return "senior";
  return "adulto";
}

/**
 * Generates a deterministic DiceBear open-peeps avatar based on sex and age.
 *
 * As regras vivem nas tabelas acima (HEAD, FACE, FACIAL_HAIR, ...), indexadas
 * por gênero e/ou faixa etária — ler a tabela é ler a regra.
 */
export function generateAvatar({ seed, sexo, idade }: AvatarOptions): string {
  const genero: Genero = isFeminino(sexo) ? "feminino" : "masculino";
  const faixa = faixaEtaria(idade);

  const avatar = createAvatar(openPeeps, {
    seed,
    size: 64,
    head: [...HEAD[genero][faixa]],
    face: [...FACE[faixa]],
    facialHair: [...FACIAL_HAIR[genero][faixa]],
    facialHairProbability: FACIAL_HAIR_PROBABILITY[genero][faixa],
    accessories: [...ACCESSORIES],
    accessoriesProbability: ACCESSORIES_PROBABILITY[faixa],
  });

  return avatar.toDataUri();
}
