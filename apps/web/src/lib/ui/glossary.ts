/**
 * Glossário de termos do produto Flint.
 *
 * Estes termos mantêm capitalização intencional, **contrariando** a regra
 * global de sentence case do sistema de design. Toda string de UI que exibir
 * um destes nomes deve importar daqui em vez de hardcodar a string — isso
 * evita que alguém "consertar" a capitalização por descuido no futuro.
 *
 * Regras de escrita:
 *  - "Personas" é nome de seção do produto quando aparece em "Minhas Personas"
 *    (navegação). Em contextos genéricos ("20 personas selecionadas") usa-se
 *    minúsculo normal.
 *  - "Quali" é nome de produto — mantém sempre capitalizado ("Pesquisa Quali",
 *    "Pesquisas Quali", "Iniciar pesquisa Quali").
 *  - "Espaço" / "Espaços" é entidade nomeada — mantém sempre capitalizado
 *    ("Enviar ao Espaço", "Buscar Espaços...", "Criar novo Espaço").
 *
 * Referências: ver `docs/screenshots/UX-AUDIT.md` (seção 1.1) e
 * `CLAUDE.md`/`memory/feedback_no_uppercase.md`.
 */
export const GLOSSARY = {
  PERSONAS: "Personas",
  QUALI: "Quali",
  ESPACO: "Espaço",
  ESPACOS: "Espaços",
  AI_SQUADS: "AI Squads",
  // Nome próprio da autoria de squads. Hoje sem tela própria (a autoria virou
  // variante de /canvas/library/squads), mas o termo segue no vocabulário do
  // time e da documentação — capitalizado
  // como nome de seção do produto, não sentence case de rótulo comum.
  ESTUDIO: "Estúdio",
  // Nome da ferramenta de autoria, em inglês e com o núcleo por último ("Squad
  // Studio", nunca "Studio Squad"): header do compor e entrada da sidebar para
  // quem autora (cria um squad em branco e abre a vista Plano dele).
  SQUAD_STUDIO: "Squad Studio",
} as const;

type ProductTerm = (typeof GLOSSARY)[keyof typeof GLOSSARY];

/**
 * Frases-padrão montadas com o glossário — use estas onde possível para
 * não reconstruir a string manualmente.
 */
export const GLOSSARY_PHRASES = {
  MINHAS_PERSONAS: `Minhas ${GLOSSARY.PERSONAS}`,
  // Entrada da biblioteca de squads na sidebar, sob o grupo "AI Squads": o
  // par de "Minhas Personas" sob "Personas Sintéticas" (18/09). O grupo leva
  // o nome da tool, e é o grupo inteiro que apaga quando o admin a revoga.
  MINHAS_SQUADS: "Minhas Squads",
  PESQUISA_QUALI: `Pesquisa ${GLOSSARY.QUALI}`,
  PESQUISAS_QUALI: `Pesquisas ${GLOSSARY.QUALI}`,
  INICIAR_PESQUISA_QUALI: `Iniciar pesquisa ${GLOSSARY.QUALI}`,
  ENVIAR_AO_ESPACO: `Enviar ao ${GLOSSARY.ESPACO}`,
  CRIAR_NOVO_ESPACO: `Criar novo ${GLOSSARY.ESPACO}`,
  BUSCAR_ESPACOS: `Buscar ${GLOSSARY.ESPACOS}...`,
} as const;
