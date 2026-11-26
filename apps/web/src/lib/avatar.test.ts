import { describe, it, expect, beforeEach, vi } from "vitest";
import { generateAvatar } from "./avatar";

// Golden master de `generateAvatar`. O valor observável do módulo é o par
// (opções entregues ao DiceBear, data URI final). O data URI sozinho é uma rede
// fraca: o DiceBear escolhe UM item de cada array a partir do seed, então
// remover/reordenar um item no fim de um array de 10 pode não mudar a imagem
// daquele seed. Por isso o mock abaixo mantém o `createAvatar` REAL (via
// `importOriginal`) e apenas registra as opções — assim o snapshot fixa os
// arrays inteiros, que é exatamente a lógica de ramificação sob refatoração.
const { optionsLog } = vi.hoisted(() => ({ optionsLog: [] as unknown[] }));

vi.mock("@dicebear/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dicebear/core")>();
  return {
    ...actual,
    createAvatar: (...args: Parameters<typeof actual.createAvatar>) => {
      optionsLog.push(args[1]);
      return actual.createAvatar(...args);
    },
  };
});

/** Roda `generateAvatar` e devolve as opções que chegaram ao DiceBear. */
function capture(sexo: string, idade: number): Record<string, unknown> {
  optionsLog.length = 0;
  generateAvatar({ seed: "seed-fixo", sexo, idade });
  expect(optionsLog).toHaveLength(1);
  return optionsLog[0] as Record<string, unknown>;
}

/**
 * `accessoriesProbability` identifica a faixa etária sem ambiguidade
 * (senior 50 / adulto 25 / jovem 10) e `facialHairProbability === 0`
 * identifica o gênero feminino. Derivar o rótulo daqui mantém a tabela
 * legível sem repetir o array inteiro em cada linha.
 */
function classify(sexo: string, idade: number): string {
  const opts = capture(sexo, idade);
  const faixa = { 50: "senior", 25: "adulto", 10: "jovem" }[
    opts.accessoriesProbability as number
  ];
  const genero = opts.facialHairProbability === 0 ? "feminino" : "masculino";
  return `${genero}/${faixa}`;
}

describe("generateAvatar — golden master das opções do DiceBear", () => {
  beforeEach(() => {
    optionsLog.length = 0;
  });

  it("1. matriz gênero × faixa etária: opções completas entregues ao DiceBear", () => {
    const matriz = [
      { sexo: "Feminino", idade: 29 },
      { sexo: "Feminino", idade: 40 },
      { sexo: "Feminino", idade: 60 },
      { sexo: "Masculino", idade: 29 },
      { sexo: "Masculino", idade: 40 },
      { sexo: "Masculino", idade: 60 },
    ];

    const resultado = matriz.map(({ sexo, idade }) => ({
      caso: `${sexo}/${idade}`,
      ...capture(sexo, idade),
    }));

    expect(resultado).toMatchInlineSnapshot(`
      [
        {
          "accessories": [
            "glasses",
            "glasses2",
            "glasses3",
            "glasses4",
            "glasses5",
            "sunglasses",
          ],
          "accessoriesProbability": 10,
          "caso": "Feminino/29",
          "face": [
            "smile",
            "smileBig",
            "smileLOL",
            "cheeky",
            "cute",
            "lovingGrin1",
            "lovingGrin2",
            "eatingHappy",
          ],
          "facialHair": [],
          "facialHairProbability": 0,
          "head": [
            "bangs",
            "bangs2",
            "buns",
            "longCurly",
            "longBangs",
            "mediumBangs",
            "mediumBangs2",
            "twists",
          ],
          "seed": "seed-fixo",
          "size": 64,
        },
        {
          "accessories": [
            "glasses",
            "glasses2",
            "glasses3",
            "glasses4",
            "glasses5",
            "sunglasses",
          ],
          "accessoriesProbability": 25,
          "caso": "Feminino/40",
          "face": [
            "calm",
            "smile",
            "explaining",
            "driven",
            "serious",
            "smileTeethGap",
          ],
          "facialHair": [],
          "facialHairProbability": 0,
          "head": [
            "long",
            "medium1",
            "medium2",
            "medium3",
            "mediumStraight",
            "bun",
            "bun2",
            "cornrows",
          ],
          "seed": "seed-fixo",
          "size": 64,
        },
        {
          "accessories": [
            "glasses",
            "glasses2",
            "glasses3",
            "glasses4",
            "glasses5",
            "sunglasses",
          ],
          "accessoriesProbability": 50,
          "caso": "Feminino/60",
          "face": [
            "calm",
            "old",
            "solemn",
            "serious",
            "blank",
            "tired",
          ],
          "facialHair": [],
          "facialHairProbability": 0,
          "head": [
            "grayBun",
            "bun",
            "bun2",
            "medium1",
            "medium2",
          ],
          "seed": "seed-fixo",
          "size": 64,
        },
        {
          "accessories": [
            "glasses",
            "glasses2",
            "glasses3",
            "glasses4",
            "glasses5",
            "sunglasses",
          ],
          "accessoriesProbability": 10,
          "caso": "Masculino/29",
          "face": [
            "smile",
            "smileBig",
            "smileLOL",
            "cheeky",
            "cute",
            "lovingGrin1",
            "lovingGrin2",
            "eatingHappy",
          ],
          "facialHair": [
            "chin",
            "moustache1",
            "moustache2",
            "goatee1",
          ],
          "facialHairProbability": 20,
          "head": [
            "short1",
            "short2",
            "short3",
            "short4",
            "short5",
            "pomp",
            "mohawk",
            "flatTop",
            "hatBeanie",
            "hatHip",
          ],
          "seed": "seed-fixo",
          "size": 64,
        },
        {
          "accessories": [
            "glasses",
            "glasses2",
            "glasses3",
            "glasses4",
            "glasses5",
            "sunglasses",
          ],
          "accessoriesProbability": 25,
          "caso": "Masculino/40",
          "face": [
            "calm",
            "smile",
            "explaining",
            "driven",
            "serious",
            "smileTeethGap",
          ],
          "facialHair": [
            "goatee1",
            "goatee2",
            "moustache3",
            "moustache5",
            "moustache7",
            "full",
          ],
          "facialHairProbability": 45,
          "head": [
            "short1",
            "short2",
            "short3",
            "shaved1",
            "shaved2",
            "flatTop",
            "flatTopLong",
            "pomp",
          ],
          "seed": "seed-fixo",
          "size": 64,
        },
        {
          "accessories": [
            "glasses",
            "glasses2",
            "glasses3",
            "glasses4",
            "glasses5",
            "sunglasses",
          ],
          "accessoriesProbability": 50,
          "caso": "Masculino/60",
          "face": [
            "calm",
            "old",
            "solemn",
            "serious",
            "blank",
            "tired",
          ],
          "facialHair": [
            "full",
            "full2",
            "full3",
            "full4",
            "chin",
          ],
          "facialHairProbability": 80,
          "head": [
            "grayMedium",
            "grayShort",
            "noHair1",
            "noHair2",
            "noHair3",
          ],
          "seed": "seed-fixo",
          "size": 64,
        },
      ]
    `);
  });

  it("2. normalização de gênero: caixa, acento, espaço e sinônimos", () => {
    const variantes = [
      "Feminino",
      "feminino",
      "feminino ",
      "FEMININO",
      "F",
      "f",
      "Fêmea",
      "Mulher",
      "mulher cis",
      "menina",
      "Masculino",
      "masculino",
      "M",
      "m",
      "Homem",
      "",
      "   ",
      "Não binário",
      "outro",
    ];

    const tabela = variantes.map((sexo) => `${JSON.stringify(sexo)} -> ${classify(sexo, 40)}`);

    expect(tabela).toMatchInlineSnapshot(`
      [
        ""Feminino" -> feminino/adulto",
        ""feminino" -> feminino/adulto",
        ""feminino " -> feminino/adulto",
        ""FEMININO" -> feminino/adulto",
        ""F" -> feminino/adulto",
        ""f" -> feminino/adulto",
        ""Fêmea" -> feminino/adulto",
        ""Mulher" -> feminino/adulto",
        ""mulher cis" -> feminino/adulto",
        ""menina" -> feminino/adulto",
        ""Masculino" -> masculino/adulto",
        ""masculino" -> masculino/adulto",
        ""M" -> masculino/adulto",
        ""m" -> masculino/adulto",
        ""Homem" -> masculino/adulto",
        """ -> masculino/adulto",
        ""   " -> masculino/adulto",
        ""Não binário" -> masculino/adulto",
        ""outro" -> masculino/adulto",
      ]
    `);
  });

  it("3. fronteiras de faixa etária (jovem < 30, adulto 30..50, sênior > 50)", () => {
    const idades = [0, 18, 29, 30, 31, 49, 50, 51, 70, 120];

    const tabela = idades.map((idade) => `${idade} -> ${classify("Masculino", idade)}`);

    expect(tabela).toMatchInlineSnapshot(`
      [
        "0 -> masculino/jovem",
        "18 -> masculino/jovem",
        "29 -> masculino/jovem",
        "30 -> masculino/adulto",
        "31 -> masculino/adulto",
        "49 -> masculino/adulto",
        "50 -> masculino/adulto",
        "51 -> masculino/senior",
        "70 -> masculino/senior",
        "120 -> masculino/senior",
      ]
    `);
  });

  it("4. seed e size são repassados sem alteração", () => {
    const opts = capture("Feminino", 40);

    expect(opts.seed).toBe("seed-fixo");
    expect(opts.size).toBe(64);
  });

  it("5. retorna um data URI SVG determinístico por seed (createAvatar real)", () => {
    const a = generateAvatar({ seed: "persona-1", sexo: "Feminino", idade: 34 });
    const b = generateAvatar({ seed: "persona-1", sexo: "Feminino", idade: 34 });
    const c = generateAvatar({ seed: "persona-2", sexo: "Feminino", idade: 34 });

    expect(a.startsWith("data:image/svg+xml;utf8,")).toBe(true);
    expect(b).toBe(a);
    expect(c).not.toBe(a);
  });

  it("6. arrays entregues são cópias mutáveis, não as constantes do módulo", () => {
    const primeira = capture("Feminino", 40);
    const head = primeira.head as string[];
    head.push("valor-injetado");

    const segunda = capture("Feminino", 40);

    expect(segunda.head).not.toContain("valor-injetado");
  });
});
