/**
 * Desafios sugeridos do perfil demo-febraban, agrupados por tema.
 *
 * Portado do aira-demo-febraban. Cada tema traz 3 desafios escritos para o
 * público da Febraban Tech (C-level, CIO/CTO, heads de inovação, risco e
 * produto): parte de uma dor reconhecível do setor — priorização de
 * oportunidades, pressão regulatória do BCB, resposta a mudanças de cenário — e
 * termina numa pergunta de decisão, que é o que o produto entrega.
 *
 * ⚠️ DIVERGÊNCIA EM RELAÇÃO À ORIGEM — leia antes de editar o texto.
 * No demo, a triagem é uma heurística local (`select-squad.ts`) que casa
 * palavras do desafio contra as keywords de cada squad, e o texto foi calibrado
 * para cair num time específico; um teste travava esse roteamento. **Aqui não
 * existe `select-squad.ts`**: a triagem é do backend (api-ai-squad). Logo:
 *   - `expectedSquadId` é DOCUMENTAÇÃO da intenção original, não contrato — nada
 *     no front o lê;
 *   - `squad-impact-simulation` (tema "Impactos") **não existe** no
 *     catálogo deste repo (`src/mocks/aira-squad-mock-data.ts`);
 *   - o teste de roteamento da origem NÃO foi portado, porque travaria uma
 *     heurística que não roda aqui.
 * Editar o texto é seguro do ponto de vista de roteamento; o que muda é o que o
 * backend vai interpretar.
 *
 * O usuário não vê time nenhum aqui: a squad só aparece depois da triagem. Os
 * temas são atalho de navegação, não rótulo de produto.
 *
 * ESTRUTURA fato + pergunta — o card abre com o fato em peso normal e fecha com
 * a pergunta em negrito, para o leitor reconhecer de relance o que a sessão vai
 * responder. Os SEIS TEXTOS são os que já estavam aqui: o recorte não alterou
 * uma palavra, só marcou onde o fato termina e a pergunta começa.
 * `challengePrompt()` remonta a frase inteira para o PromptBar e para a triagem,
 * então o que o motor recebe continua sendo exatamente o mesmo texto de antes.
 */

export interface ChallengeSuggestion {
  /** Título curto do card — sentence case, sem ponto final. */
  title: string;
  /** O fato que muda o jogo. Abre o card, em peso normal. */
  context: string;
  /** A pergunta que o time responde. Fecha o card, em negrito. */
  question: string;
  /** Time que a triagem escolhia para este desafio NO DEMO de origem. Não vai
      para a UI e nada aqui o lê — ver a nota de divergência no topo do arquivo. */
  expectedSquadId: string;
}

/**
 * Texto integral do desafio — o que vai para o PromptBar e o que a triagem lê.
 *
 * O card quebra o desafio em dois pedaços só para dar peso à pergunta; o motor
 * recebe a frase inteira. Vive aqui, e não duplicado como um terceiro campo,
 * para não existir versão de texto que envelhece sozinha.
 *
 * ⚠ A divisão em `context`/`question` NÃO pode perder vocabulário: a triagem do
 * backend lê o resultado desta função, e é o vocabulário que decide o time. Ao
 * editar um desafio, mexa nas duas partes pensando na frase remontada.
 */
export function challengePrompt(s: Pick<ChallengeSuggestion, "context" | "question">): string {
  return `${s.context} ${s.question}`;
}

export interface ChallengeTheme {
  /** Id do tema — só valor da tab, único dentro desta lista. Não precisa casar
      com as categorias da vitrine (SQUAD_CATEGORIES). */
  id: string;
  label: string;
  suggestions: ChallengeSuggestion[];
}

export const CHALLENGE_THEMES: ChallengeTheme[] = [
  {
    id: "opportunity",
    label: "Identificar oportunidades",
    suggestions: [
      {
        title: "Monetização do Open Finance",
        context:
          "55 milhões de brasileiros já compartilham dados via Open Finance, mas nenhum banco avaliado no FinFacts 2026 ofereceu produto ou benefício ao cliente imediatamente após o consentimento de dados.",
        question: "Como reter e atrair clientes usando dados de Open Finance?",
        expectedSquadId: "squad-opportunity-committee",
      },
      {
        title: "Segmentos subatendidos",
        context:
          "PMEs e autônomos seguem com baixa profundidade de relacionamento bancário, apesar do avanço geral da digitalização das transações no setor.",
        question: "Como crescer em segmentos subatendidos como PMEs e autônomos?",
        expectedSquadId: "squad-opportunity-committee",
      },
      {
        title: "Embedded finance",
        // ⚠ "sem se tornar", não "em se tornar": o texto perdeu o "s" em algum
        // ponto e a frase invertia de sentido — o parceiro busca oferecer
        // serviço financeiro JUSTAMENTE para não virar instituição regulada.
        // Corrigido junto com o recorte, que já tocava esta linha.
        context:
          "Parceiros não financeiros (varejo, marketplaces, SaaS verticais) buscam oferecer serviços financeiros na própria jornada do cliente, sem se tornar instituições reguladas.",
        question:
          "Como o banco pode se tornar provedor de serviços financeiros para esses parceiros?",
        expectedSquadId: "squad-opportunity-committee",
      },
    ],
  },
  {
    id: "impacts",
    label: "Mapear impactos",
    suggestions: [
      {
        title: "Portabilidade digital de previdência",
        context:
          "A portabilidade de previdência, antes lenta e burocrática, virou jornada 100% digital com o Open Insurance. O que protegia a carteira por fricção agora exige reter o cliente pela proposta de valor.",
        question:
          "Qual o impacto dessa mudança para a retenção de clientes de previdência?",
        expectedSquadId: "squad-impact-simulation",
      },
      {
        title: "Pix Automático como concorrente da recorrência",
        context:
          "O Pix Automático permite débitos recorrentes autorizados uma única vez, disputando diretamente o espaço hoje ocupado por débito automático e assinaturas em cartão.",
        question:
          "Qual o impacto dessa mudança na receita de tarifas e na estratégia de recorrência?",
        expectedSquadId: "squad-impact-simulation",
      },
      {
        title: "Novo contrato de seguro (Lei 15.040)",
        context:
          "A seguradora passou a ter prazos rígidos de resposta e pagamento em sinistros, e o dever de alertar proativamente o cliente sobre o que é relevante na apólice; antes, essa responsabilidade era do próprio segurado.",
        question:
          "Qual o impacto dessa mudança na experiência do cliente durante um sinistro?",
        expectedSquadId: "squad-impact-simulation",
      },
    ],
  },
];
