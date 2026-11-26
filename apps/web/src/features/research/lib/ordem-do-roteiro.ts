/**
 * Põe as respostas de cada persona na ordem do roteiro.
 *
 * O backend não grava a posição da pergunta: todas as respostas de uma persona
 * saem com o mesmo `criado_em`, e o `/resultados` ordena só por
 * `(persona_nome, criado_em)`, então o Postgres devolve as perguntas de cada
 * persona numa ordem qualquer. Na entrevista a sequência importa (a pergunta
 * anterior condiciona a seguinte), e a leitura tem de seguir a mesma ordem em
 * que as perguntas foram feitas.
 *
 * A chave é `bloco + pergunta`, normalizada; se o LLM devolveu o bloco com outro
 * texto, vale só a pergunta. O que não casa com o roteiro fica depois, na ordem
 * em que veio. Sem roteiro, o resultado volta intacto.
 */
import type { EntrevistaResultado } from "@/features/users/types";
import type { QuestionnaireBlock } from "@/mocks";

const normalizar = (texto: string) => texto.trim().replaceAll(/\s+/g, " ").toLowerCase();

const chave = (bloco: string, pergunta: string) => `${normalizar(bloco)}\u0000${normalizar(pergunta)}`;

export function ordenarRespostasPeloRoteiro(
  data: EntrevistaResultado,
  roteiro: QuestionnaireBlock[] | undefined,
): EntrevistaResultado {
  if (!roteiro?.length) return data;

  // Com mais de um grupo, o mesmo bloco se repete por `scope`: vale a 1ª posição.
  const porBlocoEPergunta = new Map<string, number>();
  const porPergunta = new Map<string, number>();
  let posicao = 0;
  for (const bloco of roteiro) {
    for (const pergunta of bloco.questions) {
      const k = chave(bloco.label, pergunta);
      if (!porBlocoEPergunta.has(k)) porBlocoEPergunta.set(k, posicao);
      const p = normalizar(pergunta);
      if (!porPergunta.has(p)) porPergunta.set(p, posicao);
      posicao++;
    }
  }

  const posicaoDe = (bloco: string, pergunta: string) =>
    porBlocoEPergunta.get(chave(bloco, pergunta)) ??
    porPergunta.get(normalizar(pergunta)) ??
    Number.MAX_SAFE_INTEGER;

  return {
    ...data,
    personas: data.personas.map((persona) => ({
      ...persona,
      // `sort` é estável: o que não casa mantém a ordem relativa de chegada.
      respostas: [...persona.respostas].sort(
        (a, b) => posicaoDe(a.bloco, a.pergunta) - posicaoDe(b.bloco, b.pergunta),
      ),
    })),
  };
}
