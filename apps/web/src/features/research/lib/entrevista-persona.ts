/**
 * Converte o participante de uma entrevista (GET /resultados → `personas[]`) no
 * `PersonaProfile` que os cards e a ficha consomem. Campos que o resultado não
 * traz ficam vazios. Usado pelo resultado (ResearchView) e pelo questionário
 * aberto a partir dele (QualiFormsView).
 */
import type { EntrevistaPersona, PersonaProfile } from "@/features/users/types";

export function entrevistaPersonaToProfile(p: EntrevistaPersona): PersonaProfile {
  return {
    id: p.persona_id,
    nome: p.nome,
    idade: p.info.idade ?? 0,
    sexo: p.info.genero ?? "",
    escolaridade: p.info.escolaridade ?? "",
    classe: p.info.classe ?? "",
    cidade: p.info.cidade ?? "",
    bairro: p.info.bairro ?? "",
    profissao: p.info.ocupacao ?? "",
    estadoCivil: "",
    filhos: 0,
    cargo: "",
    rendaFamiliar: "",
    idadeFilhos: "",
    atributosComportamentais: p.atributos_comportamentais,
    atributosDemograficos: p.atributos_demograficos,
    atributosFirmograficos: p.atributos_firmograficos,
    resumo: "",
    narrativa: {},
    personalidade: { ocean: { openness: 0, conscientiousness: 0, extraversion: 0, agreeableness: 0, neuroticism: 0 } },
    axiomas: {},
    conhecimento: { pontos: [] },
  };
}
