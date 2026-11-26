/**
 * O ponto de vista e o raciocínio do agente, lidos e gravados NA PROSA do card.
 *
 * Na reunião técnica de 14/09 o Edu pediu que a configuração do agente tivesse
 * ponto de vista, raciocínio e estilo de comunicação, em vez de uma descrição
 * sintética. Os dois primeiros já existem no corpus, como seções do card
 * (`StudioAgent.persona`, que é o próprio prompt do agente): `## Sua lente` em
 * 22 dos 23 agentes e `## Seu processo padrão` em 17. Criar chave nova para eles
 * duplicaria o texto que o motor já lê; a ficha passa a editar a seção.
 *
 * O estilo de comunicação não existe em card nenhum e espera o material do Edu.
 */

export const SECAO_PONTO_DE_VISTA = "Sua lente";
export const SECAO_RACIOCINIO = "Seu processo padrão";

/** A ordem em que o card escreve as seções. Seção nova entra antes da primeira
    que vem depois dela aqui; sem nenhuma, vai para o fim. */
const ORDEM_DO_CARD = [
  SECAO_PONTO_DE_VISTA,
  "Como você participa, por modo de trabalho",
  SECAO_RACIOCINIO,
  "Seus instrumentos",
  "Seus dossiês",
];

export interface AgentPerspective {
  /** O corpo de `## Sua lente`, em markdown. Vazio = o card não tem a seção. */
  pointOfView: string;
  /** O corpo de `## Seu processo padrão`, em markdown. */
  reasoning: string;
}

const TITULO = /^## (.+?)\s*$/;

interface Secao {
  titulo: string;
  /** Linha do título. */
  inicio: number;
  /** Primeira linha depois da seção (exclusiva). */
  fim: number;
}

function secoesDe(linhas: string[]): Secao[] {
  const achadas: Secao[] = [];
  let emCodigo = false;
  linhas.forEach((linha, i) => {
    /* Um `## ` dentro de bloco de código é exemplo, não seção. */
    if (linha.trimStart().startsWith("```")) emCodigo = !emCodigo;
    if (emCodigo) return;
    const m = TITULO.exec(linha);
    if (m) achadas.push({ titulo: m[1], inicio: i, fim: linhas.length });
  });
  for (let k = 0; k < achadas.length - 1; k++) achadas[k].fim = achadas[k + 1].inicio;
  return achadas;
}

/** O corpo de uma seção do card, sem o título e sem as bordas em branco. */
export function secaoDaPersona(persona: string, titulo: string): string {
  const linhas = persona.split("\n");
  const secao = secoesDe(linhas).find((s) => s.titulo === titulo);
  if (!secao) return "";
  return linhas.slice(secao.inicio + 1, secao.fim).join("\n").trim();
}

/**
 * O card com o corpo de uma seção trocado. Corpo vazio tira a seção inteira;
 * seção ausente com corpo nasce na posição de `ORDEM_DO_CARD`. Corpo igual ao
 * que já está lá devolve o card intacto, para salvar a ficha sem mexer nesta
 * seção não reformatar o arquivo.
 */
export function comSecaoDaPersona(persona: string, titulo: string, corpo: string): string {
  const texto = corpo.trim();
  if (texto === secaoDaPersona(persona, titulo)) return persona;

  const linhas = persona.split("\n");
  const secoes = secoesDe(linhas);
  const bloco = texto ? [`## ${titulo}`, "", ...texto.split("\n"), ""] : [];

  const atual = secoes.find((s) => s.titulo === titulo);
  if (atual) {
    return [...linhas.slice(0, atual.inicio), ...bloco, ...linhas.slice(atual.fim)].join("\n");
  }

  const posicao = ORDEM_DO_CARD.indexOf(titulo);
  const seguinte = secoes.find((s) => posicao >= 0 && ORDEM_DO_CARD.indexOf(s.titulo) > posicao);
  if (seguinte) {
    return [...linhas.slice(0, seguinte.inicio), ...bloco, ...linhas.slice(seguinte.inicio)].join(
      "\n",
    );
  }
  const base = persona.trimEnd();
  return base ? `${base}\n\n${bloco.join("\n")}` : bloco.join("\n");
}

export function perspectivaDoAgente(persona: string): AgentPerspective {
  return {
    pointOfView: secaoDaPersona(persona, SECAO_PONTO_DE_VISTA),
    reasoning: secaoDaPersona(persona, SECAO_RACIOCINIO),
  };
}

export function comPerspectiva(persona: string, perspectiva: AgentPerspective): string {
  return comSecaoDaPersona(
    comSecaoDaPersona(persona, SECAO_PONTO_DE_VISTA, perspectiva.pointOfView),
    SECAO_RACIOCINIO,
    perspectiva.reasoning,
  );
}
