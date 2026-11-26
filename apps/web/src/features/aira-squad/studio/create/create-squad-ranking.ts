/**
 * A ordenação dos squads na tela de criar — derivação pura do que a pessoa
 * escreveu na primeira pergunta.
 *
 * A pergunta "que decisão este squad ajuda a tomar?" trabalha DUAS vezes: ela é
 * o alvo da sessão (o campo que o squad novo já nasce com) e é o filtro do que
 * já roda. Foi o que dispensou uma tela de busca separada — e é por isso que
 * ela vive aqui, e não só no formulário do squad.
 *
 * A pontuação é deliberadamente simples: palavras em comum com o nome e a
 * descrição, o nome pesando mais. Não é busca semântica e não finge ser — com
 * sete squads no acervo, o que a pessoa precisa é que o parecido suba, não que
 * um ranking seja exato. Quando o assistente de composição existir, ele entra
 * ao lado disto, não no lugar.
 */

export interface RankableSquad {
  slug: string;
  name: string;
  description: string;
}

export interface RankedSquad<T extends RankableSquad> {
  squad: T;
  /** 0 = nenhuma palavra em comum. A tela usa isto para saber se achou algo. */
  score: number;
}

/* Palavras que aparecem em qualquer frase e não distinguem nada. Curta de
   propósito: uma lista longa começa a derrubar termo de domínio ("de risco",
   "por lente"), e o custo de um falso positivo aqui é uma linha fora de ordem. */
const VAZIAS = new Set([
  "a", "as", "o", "os", "um", "uma", "uns", "umas",
  "de", "do", "da", "dos", "das", "em", "no", "na", "nos", "nas",
  "por", "para", "pra", "com", "sem", "sob", "sobre", "ate", "e", "ou",
  "que", "se", "ao", "aos", "à", "às", "the",
]);

/** Minúsculas, sem acento, só letras e números — "Comitê" e "comite" são a mesma palavra. */
export function termos(texto: string): string[] {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 2 && !VAZIAS.has(t));
}

/**
 * Os squads ordenados pela proximidade com `pergunta`.
 *
 * Pergunta vazia devolve a ordem alfabética, com score 0 em todos: a tela
 * mostra a lista inteira e não afirma que algum é mais perto de nada. Com
 * pergunta, o que pontua sobe e o resto segue por nome — nunca some, porque
 * esconder o acervo de quem está começando é o oposto do que a tela faz.
 */
export function rankSquads<T extends RankableSquad>(
  squads: readonly T[],
  pergunta: string,
): RankedSquad<T>[] {
  const alvo = new Set(termos(pergunta));
  const porNome = (a: T, b: T) => a.name.localeCompare(b.name, "pt-BR");

  if (alvo.size === 0) {
    return [...squads].sort(porNome).map((squad) => ({ squad, score: 0 }));
  }

  return [...squads]
    .map((squad) => {
      /* O nome vale 2 e a descrição 1: quem escreve "comitê de crise" está
         apontando para um squad, e quem escreve "risco regulatório" está
         descrevendo um trabalho. Os dois casos precisam funcionar, e o primeiro
         precisa vencer o segundo quando os dois casam. */
      const doNome = new Set(termos(squad.name));
      const daDescricao = new Set(termos(squad.description));
      let score = 0;
      for (const t of alvo) {
        if (doNome.has(t)) score += 2;
        else if (daDescricao.has(t)) score += 1;
      }
      return { squad, score };
    })
    .sort((a, b) => b.score - a.score || porNome(a.squad, b.squad));
}

/** Achou alguma coisa? É o que decide entre a lista e o estado sem resultado. */
export function temAlgumPerto<T extends RankableSquad>(rank: readonly RankedSquad<T>[]): boolean {
  return rank.some((r) => r.score > 0);
}
