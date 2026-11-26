/* ── Types ────────────────────────────────────────────── */
import type { AttributeChip } from "@/features/review/types";

/** Composição real das personas que responderam à entrevista (campo `amostra`). */
export interface Amostra {
  total: number;
  attributes: AttributeChip[];
}

export interface TimelineEvent {
  ano: number;
  eventoTipo: string;
  descricao: string;
  impacto?: string;
}

export interface Relacionamento {
  nome: string;
  relacao: string;
  dinamica: string;
}

export interface PersonaProfile {
  id: string;
  /** Grupo/cluster de origem da persona (quando importada de um grupo). */
  clusterId?: string;
  nome: string;
  idade: number;
  sexo: string;
  classe: string;
  escolaridade: string;
  estadoCivil: string;
  filhos: number;
  profissao: string;
  cidade: string;
  resumo: string;
  /* ── Extended fields ── */
  bairro: string;
  cargo: string;
  rendaFamiliar: string;
  idadeFilhos: string;
  /* ── Síntese final (etapa 11) ── */
  /** Frase de impacto sintetizando "quem sou e meu conflito central". */
  identity?: string;
  /** Frase curta de filosofia de vida (etapa 2). */
  fraseAxioma?: string;
  /** 5 badges curtas (1–2 palavras) eleitas pela etapa 11.5. Quando ausente,
   *  o header faz fallback para o conjunto fixo (sexo/classe/escolaridade/
   *  estadoCivil/filhos). */
  badges?: string[];
  /** Atributos comportamentais concretos (rótulo + valor) usados p/ gerar a
   *  persona. Renderizados como seção "Dados comportamentais" (rótulo: valor)
   *  acima da demográfica em PersonaProfileSections. */
  atributosComportamentais?: { nome: string; valor: string }[];
  /** Atributos demográficos concretos (rótulo + valor) usados p/ gerar a
   *  persona. Mesmo formato de atributosComportamentais. */
  atributosDemograficos?: { nome: string; valor: string }[];
  /** Parágrafo demográfico em terceira pessoa (etapa 11). */
  resumoDemografico?: string;
  /* ── Narrativa ──
     `resumo` é o novo shape canônico (parágrafo único). Os campos
     estruturados (timeline, relacionamentos, geracao, etc.) ficam
     opcionais como dados legados — a UI não os renderiza mais.
     `expressaoComunicacao` e `detalhesHumanizadores` (etapa 11) viram
     sub-blocks dentro do accordion Narrativa. */
  narrativa: {
    resumo?: string;
    expressaoComunicacao?: string;
    detalhesHumanizadores?: string;
    statusAtual?: string;
    timeline?: TimelineEvent[];
    relacionamentos?: Relacionamento[];
    geracao?: string;
    referenciasCulturais?: string[];
  };
  /* ── Personalidade ──
     OCEAN ranges permanecem renderizados. `resumo` substitui os
     campos legados (tomBase, estiloDecisao, etc.). */
  personalidade: {
    ocean: {
      openness: number;
      conscientiousness: number;
      extraversion: number;
      agreeableness: number;
      neuroticism: number;
    };
    resumo?: string;
    tomBase?: string;
    estiloDecisao?: string;
    toleranciaRisco?: string;
    racionalidade?: string;
    comunicacao?: string[];
    valoresSchwartz?: string[];
  };
  /* ── Axiomas ── */
  axiomas: {
    resumo?: string;
    visaoMundo?: string;
    valoresCentrais?: string[];
    antiValores?: string[];
    principiosEticos?: string[];
    prioridadesVida?: string[];
  };
  /* ── Conhecimento ──
     `pontos` é a lista de rótulos curtos (1-3 palavras) que humanizam o
     repertório da persona, renderizados como badges no accordion. */
  conhecimento: {
    pontos: string[];
    expertTopics?: string[];
    intermediateTopics?: string[];
    ignorantTopics?: string[];
    velocidadeAprendizado?: string;
    conscienciaMarca?: string;
  };
  /* ── Consumo (novo) ── */
  consumo?: {
    resumo: string;
  };
  /* ── Comportamento (novo) ──
     `ganhos`, `dores` e `necessidades` (etapa 2) acompanham o `resumo`
     comportamental dentro do mesmo sub-block do accordion Conhecimento e
     cotidiano. 3 itens cada quando preenchidos. */
  comportamento?: {
    resumo: string;
    ganhos?: string[];
    dores?: string[];
    necessidades?: string[];
  };
  /* ── Psicologia (novo) — tensões, vulnerabilidades, motivações ── */
  psicologia?: {
    tensaoCentral?: string;
    vulnerabilidadesMedos?: string;
    objetivosMotivacoes?: string;
  };
  /* ── B2B (etapa 2 — `2.gerar-perfis-demograficos.md` → `class B2B`) ──
     5 campos exclusivos da persona individual quando o grupo é B2B.
     Renderizam num accordion próprio em PersonaProfileSections, só quando
     pelo menos um deles está preenchido. Em B2C o objeto fica ausente. */
  b2b?: {
    caracteristicasEmpresa?: string;
    responsabilidadesProfissionais?: string;
    processoDecisao?: string;
    exposicaoRisco?: string;
    ambicaoEvolucao?: string;
  };
  /** Atributos firmográficos concretos (rótulo + valor) usados p/ gerar a
   *  persona B2B. Mesmo formato de atributosComportamentais. */
  atributosFirmograficos?: { nome: string; valor: string }[];
}

export interface SinteseCitacao {
  texto: string;
  persona_id: string;
}

export interface SinteseBloco {
  titulo: string;
  subtitulo: string;
  texto: string;
  citacoes: SinteseCitacao[];
}

export interface SinteseHighlight {
  /** Frase curta que condensa o achado (60–90 chars). */
  texto: string;
  /** Título do bloco temático de origem — link âncora. */
  bloco_origem?: string;
}

export type SinteseNumeroIcon =
  | "clock"
  | "users"
  | "percent"
  | "currency"
  | "chart"
  | "check";

export interface SinteseNumero {
  /** Valor em destaque: "78%", "4 em 5", "3.2h/dia". */
  valor: string;
  /** Rótulo curto que contextualiza. */
  rotulo: string;
  /** Ícone semântico opcional. */
  icone?: SinteseNumeroIcon;
}

export interface SinteseGeral {
  /** Resposta direta ao objetivo em 1–2 frases (máx. 280 chars). */
  resposta_objetivo: string;
  /** 3–5 achados principais. */
  highlights: SinteseHighlight[];
  /** 1–2 tensões/divergências entre perfis. */
  divergencias?: string[];
  /** Citação emblemática do grupo. */
  citacao_destaque?: SinteseCitacao;
  /** Dados quantitativos derivados das respostas (só quando deriváveis). */
  numeros?: SinteseNumero[];
}

/** Dados demográficos leves de uma persona, no formato do resultado de entrevista. */
export interface PersonaInfo {
  genero: string;
  idade: number;
  ocupacao: string;
  cidade: string;
  escolaridade?: string | null;
  bairro?: string | null;
  classe?: string | null;
}

/** Resposta individual de uma persona a uma pergunta em um bloco do questionário. */
export interface PersonaResposta {
  bloco: string;
  pergunta: string;
  resposta: string;
}

/** Persona no formato do resultado de entrevista sintética. */
export interface EntrevistaPersona {
  persona_id: string;
  nome: string;
  info: PersonaInfo;
  /** Atributos comportamentais concretos (rótulo + valor) da persona, mapeados
   *  no backend a partir do `persona_dados`. Alimentam a seção "Dados
   *  comportamentais" da ficha em RespostasView. Ausente em entrevistas antigas. */
  atributos_comportamentais?: { nome: string; valor: string }[];
  /** Atributos demográficos/firmográficos customizados (rótulo + valor), mapeados
   *  no backend a partir do `persona_dados`. Alimentam as seções "Dados
   *  demográficos"/"Dados firmográficos" da ficha em RespostasView. Ausente em
   *  entrevistas antigas. */
  atributos_demograficos?: { nome: string; valor: string }[];
  atributos_firmograficos?: { nome: string; valor: string }[];
  respostas: PersonaResposta[];
}

export interface EntrevistaResultado {
  nome: string;
  stats: { personas: number; blocos: number; perguntas: number; respostas: number };
  /** Síntese geral consolidada — responde o objetivo. Precede os blocos temáticos. */
  sintese_geral?: SinteseGeral;
  blocos: SinteseBloco[];
  /** @deprecated kept for backward compat — use blocos instead */
  sintese: Record<string, string>;
  sintese_perguntas: { bloco: string; pergunta: string; sintese: string }[];
  personas: EntrevistaPersona[];
  /** Composição real da amostra: chips demográficos/comportamentais/contextuais. Ausente em fallback mock. */
  amostra?: Amostra;
}
