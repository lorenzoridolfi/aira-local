// src/features/workspaces/services/artifact-service.test.ts
//
// Golden master dos serializadores "full" de artefatos. `serializePersonaFull`
// e `serializeInterviewFull` são funções puras (entrada → string), então a rede
// de proteção é um snapshot inline fixado contra o comportamento ORIGINAL:
// qualquer diferença após refatoração é mudança de comportamento, não ruído.
//
// As fixtures cobrem os dois extremos onde moram os `if`/ternários:
//   - caminho cheio (todos os blocos e arrays preenchidos);
//   - blocos ausentes (undefined) e arrays vazios.

import { describe, it, expect } from "vitest";
import type { PersonaProfile, EntrevistaResultado } from "@/features/users/types";
import { serializePersonaFull, serializeInterviewFull } from "./artifact-service";

function makeFullPersona(): PersonaProfile {
  return {
    id: "p-1",
    nome: "Ana Souza",
    idade: 34,
    sexo: "Feminino",
    classe: "B2",
    escolaridade: "Superior completo",
    estadoCivil: "Casada",
    filhos: 2,
    profissao: "Arquiteta",
    cidade: "São Paulo",
    resumo: "Arquiteta urbana focada em habitação social.",
    bairro: "Pinheiros",
    cargo: "Coordenadora de projetos",
    rendaFamiliar: "R$ 12.000",
    idadeFilhos: "8 e 12",
    narrativa: {
      statusAtual: "Estável, buscando promoção",
      geracao: "Millennial",
      referenciasCulturais: ["Friends", "Legião Urbana"],
      timeline: [
        {
          ano: 2010,
          eventoTipo: "carreira",
          descricao: "Formou-se em arquitetura",
          impacto: "abriu o primeiro emprego",
        },
        { ano: 2018, eventoTipo: "familia", descricao: "Nasceu o segundo filho" },
      ],
      relacionamentos: [
        { nome: "Carlos", relacao: "Cônjuge", dinamica: "Parceria financeira" },
        { nome: "Marta", relacao: "Mãe", dinamica: "Suporte com as crianças" },
      ],
    },
    personalidade: {
      ocean: {
        openness: 80,
        conscientiousness: 70,
        extraversion: 45,
        agreeableness: 65,
        neuroticism: 30,
      },
      tomBase: "Cordial",
      estiloDecisao: "Analítico",
      toleranciaRisco: "Média",
      racionalidade: "Alta",
      comunicacao: ["Direta", "Escrita"],
      valoresSchwartz: ["Benevolência", "Autodireção"],
    },
    axiomas: {
      visaoMundo: "O espaço público molda o comportamento",
      valoresCentrais: ["Equidade", "Estética"],
      antiValores: ["Desperdício"],
      principiosEticos: ["Transparência", "Respeito ao usuário"],
      prioridadesVida: ["Família", "Carreira"],
    },
    conhecimento: {
      pontos: ["Urbanismo"],
      expertTopics: ["Habitação social", "BIM"],
      intermediateTopics: ["Orçamento de obra"],
      ignorantTopics: ["Criptomoedas"],
      velocidadeAprendizado: "Rápida",
      conscienciaMarca: "Alta",
    },
  };
}

function makeEmptyBlocksPersona(): PersonaProfile {
  // Blocos presentes, porém com TODOS os arrays opcionais vazios: exercita o
  // ramo "objeto existe mas nada a listar".
  return {
    ...makeFullPersona(),
    idadeFilhos: "",
    narrativa: {
      statusAtual: "Recém-formado",
      geracao: "Z",
      referenciasCulturais: [],
      timeline: [],
      relacionamentos: [],
    },
    personalidade: {
      ocean: {
        openness: 10,
        conscientiousness: 20,
        extraversion: 30,
        agreeableness: 40,
        neuroticism: 50,
      },
      tomBase: "Seco",
      estiloDecisao: "Intuitivo",
      toleranciaRisco: "Alta",
      racionalidade: "Baixa",
      comunicacao: [],
      valoresSchwartz: [],
    },
    axiomas: {
      visaoMundo: "Tudo se resolve na prática",
      valoresCentrais: [],
      antiValores: [],
      principiosEticos: [],
      prioridadesVida: [],
    },
    conhecimento: {
      pontos: [],
      expertTopics: [],
      intermediateTopics: [],
      ignorantTopics: [],
      velocidadeAprendizado: "Lenta",
      conscienciaMarca: "Baixa",
    },
  };
}

function makeBarePersona(): PersonaProfile {
  // Blocos inteiramente ausentes. O tipo declara narrativa/personalidade/
  // axiomas/conhecimento como obrigatórios, mas o código de produção guarda
  // `if (n)`/`if (p)`... porque o dado real (mock/LLM) pode não trazê-los.
  // apps/web não tem strictNullChecks, então `undefined` é atribuível.
  return {
    ...makeFullPersona(),
    idadeFilhos: "",
    narrativa: undefined,
    personalidade: undefined,
    axiomas: undefined,
    conhecimento: undefined,
  };
}

function makeFullInterview(): EntrevistaResultado {
  return {
    nome: "Entrevista sobre mobilidade urbana",
    stats: { personas: 2, blocos: 2, perguntas: 3, respostas: 6 },
    blocos: [
      {
        titulo: "Deslocamento",
        subtitulo: "Como se movem hoje",
        texto: "A maioria usa transporte público por custo.",
        citacoes: [
          { texto: "Ando de metrô todo dia", persona_id: "p-1" },
          { texto: "Só uso carro no fim de semana", persona_id: "p-2" },
        ],
      },
      {
        titulo: "Barreiras",
        subtitulo: "O que trava",
        texto: "Segurança aparece como principal freio.",
        citacoes: [],
      },
    ],
    sintese: { Deslocamento: "Transporte público domina" },
    sintese_perguntas: [
      {
        bloco: "Deslocamento",
        pergunta: "Como você vai ao trabalho?",
        sintese: "Metrô é o modal dominante.",
      },
      {
        bloco: "Barreiras",
        pergunta: "O que te impede de usar bicicleta?",
        sintese: "Falta de ciclovia segura.",
      },
    ],
    personas: [
      {
        persona_id: "p-1",
        nome: "Ana Souza",
        info: {
          genero: "Feminino",
          idade: 34,
          ocupacao: "Arquiteta",
          cidade: "São Paulo",
        },
        respostas: [
          {
            bloco: "Deslocamento",
            pergunta: "Como você vai ao trabalho?",
            resposta: "De metrô, sempre.",
          },
          {
            bloco: "Barreiras",
            pergunta: "O que te impede de usar bicicleta?",
            resposta: "Não tem ciclovia no caminho.",
          },
        ],
      },
      {
        persona_id: "p-2",
        nome: "Bruno Lima",
        info: {
          genero: "Masculino",
          idade: 41,
          ocupacao: "Vendedor",
          cidade: "Guarulhos",
        },
        respostas: [
          {
            bloco: "Deslocamento",
            pergunta: "Como você vai ao trabalho?",
            resposta: "Vou de carro por causa do horário.",
          },
        ],
      },
    ],
  };
}

function makeBareInterview(): EntrevistaResultado {
  return {
    nome: "Entrevista vazia",
    stats: { personas: 0, blocos: 0, perguntas: 0, respostas: 0 },
    blocos: [],
    sintese: {},
    sintese_perguntas: [],
    personas: [],
  };
}

describe("serializePersonaFull", () => {
  it("serializa a persona completa (todos os blocos e listas preenchidos)", () => {
    expect(serializePersonaFull(makeFullPersona())).toMatchInlineSnapshot(`
      "## Persona: Ana Souza
      Idade: 34 | Sexo: Feminino | Profissão: Arquiteta (Coordenadora de projetos)
      Cidade: São Paulo | Bairro: Pinheiros | Classe: B2
      Escolaridade: Superior completo | Estado civil: Casada | Filhos: 2 (8 e 12)
      Renda familiar: R$ 12.000
      Resumo: Arquiteta urbana focada em habitação social.

      ### Narrativa
      Status atual: Estável, buscando promoção
      Geração: Millennial
      Referências culturais: Friends, Legião Urbana

      Timeline:
      - 2010 (carreira): Formou-se em arquitetura — abriu o primeiro emprego
      - 2018 (familia): Nasceu o segundo filho

      Relacionamentos:
      - Carlos (Cônjuge): Parceria financeira
      - Marta (Mãe): Suporte com as crianças

      ### Personalidade
      OCEAN → O=80 C=70 E=45 A=65 N=30
      Tom: Cordial | Decisão: Analítico | Risco: Média | Racionalidade: Alta
      Comunicação: Direta, Escrita
      Valores Schwartz: Benevolência, Autodireção

      ### Axiomas
      Visão de mundo: O espaço público molda o comportamento
      Valores centrais: Equidade, Estética
      Antivalores: Desperdício
      Princípios éticos: Transparência, Respeito ao usuário
      Prioridades de vida: Família, Carreira

      ### Conhecimento
      Expert em: Habitação social, BIM
      Intermediário em: Orçamento de obra
      Desconhece: Criptomoedas
      Aprendizado: Rápida | Consciência de marca: Alta"
    `);
  });

  it("serializa com os blocos presentes mas listas vazias", () => {
    expect(serializePersonaFull(makeEmptyBlocksPersona())).toMatchInlineSnapshot(`
      "## Persona: Ana Souza
      Idade: 34 | Sexo: Feminino | Profissão: Arquiteta (Coordenadora de projetos)
      Cidade: São Paulo | Bairro: Pinheiros | Classe: B2
      Escolaridade: Superior completo | Estado civil: Casada | Filhos: 2
      Renda familiar: R$ 12.000
      Resumo: Arquiteta urbana focada em habitação social.

      ### Narrativa
      Status atual: Recém-formado
      Geração: Z

      ### Personalidade
      OCEAN → O=10 C=20 E=30 A=40 N=50
      Tom: Seco | Decisão: Intuitivo | Risco: Alta | Racionalidade: Baixa

      ### Axiomas
      Visão de mundo: Tudo se resolve na prática

      ### Conhecimento
      Aprendizado: Lenta | Consciência de marca: Baixa"
    `);
  });

  it("serializa só o cabeçalho quando os blocos opcionais estão ausentes", () => {
    expect(serializePersonaFull(makeBarePersona())).toMatchInlineSnapshot(`
      "## Persona: Ana Souza
      Idade: 34 | Sexo: Feminino | Profissão: Arquiteta (Coordenadora de projetos)
      Cidade: São Paulo | Bairro: Pinheiros | Classe: B2
      Escolaridade: Superior completo | Estado civil: Casada | Filhos: 2
      Renda familiar: R$ 12.000
      Resumo: Arquiteta urbana focada em habitação social."
    `);
  });
});

describe("serializeInterviewFull", () => {
  it("serializa a entrevista completa (blocos, citações, perguntas e respostas)", () => {
    expect(serializeInterviewFull(makeFullInterview())).toMatchInlineSnapshot(`
      "## Entrevista: Entrevista sobre mobilidade urbana
      Stats: 2 personas · 2 blocos · 3 perguntas · 6 respostas

      ### Blocos da síntese

      **Deslocamento** — Como se movem hoje
      A maioria usa transporte público por custo.
      Citações:
        > "Ando de metrô todo dia" (p-1)
        > "Só uso carro no fim de semana" (p-2)

      **Barreiras** — O que trava
      Segurança aparece como principal freio.

      ### Síntese por pergunta
      - [Deslocamento] Como você vai ao trabalho?
        → Metrô é o modal dominante.
      - [Barreiras] O que te impede de usar bicicleta?
        → Falta de ciclovia segura.

      ### Respostas por persona

      #### Ana Souza (p-1) — Feminino, 34, Arquiteta, São Paulo
      - [Deslocamento] Como você vai ao trabalho?
        "De metrô, sempre."
      - [Barreiras] O que te impede de usar bicicleta?
        "Não tem ciclovia no caminho."

      #### Bruno Lima (p-2) — Masculino, 41, Vendedor, Guarulhos
      - [Deslocamento] Como você vai ao trabalho?
        "Vou de carro por causa do horário.""
    `);
  });

  it("serializa só o cabeçalho quando não há blocos, perguntas nem personas", () => {
    expect(serializeInterviewFull(makeBareInterview())).toMatchInlineSnapshot(`
      "## Entrevista: Entrevista vazia
      Stats: 0 personas · 0 blocos · 0 perguntas · 0 respostas"
    `);
  });
});
