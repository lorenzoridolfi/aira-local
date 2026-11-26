/** O acervo de ilustrações de agente: o manifesto das artes que EXISTEM no repositório.
 *
 * **Nome genérico, um dono por arte** (usuário, 05/10). A mesma figura serve a squads de
 * qualquer assunto, e um arquivo chamado "analista-de-viabilidade-imobiliaria" travava quem
 * montava um squad que nada tinha de imobiliário. Por isso:
 *
 * - o arquivo e o `id` são um código curto, `h-NNN` para homem e `m-NNN` para mulher, pelo
 *   `sexo` da figura (`avatars/h-001-avatar.webp` e `h-001.webp`);
 * - a arte associada a um agente se mostra com o NOME DELE na biblioteca; a sem agente
 *   mostra o código (`nomeDaArte`);
 * - cada arte tem no máximo UM agente. Os oito agentes que reaproveitavam a cara de outro
 *   ganharam arte própria em 05/10 (`h-031`…`h-033`, `m-028`…`m-032`); o teste vizinho
 *   barra dois agentes na mesma arte.
 *
 * Antes desta lista a biblioteca vinha de `MOCK_EXPERTS_ALL` mais 8 artes avulsas que nunca
 * tinham sido copiadas para cá (achado F-3 de `studio-agentes-sem-mock`); o teste vizinho
 * afirma que todo `id` daqui tem rosto e corpo em disco, e que nenhum arquivo fica de fora.
 *
 * ⚠ `avatarUrl` e o corpo são DERIVADOS do `id` (`avatarDoId`/`corpoDoId`): o caminho é
 * convenção de pasta, não dado. O `sexo` serve ao filtro de gênero do diálogo.
 */

import type { Expert } from "../types";

export interface ArteDeAvatar {
  /** O código da arte (`h-001`, `m-001`): é o basename dos dois arquivos. */
  id: string;
  /** Como a figura se apresenta: dá a letra do código e o filtro de gênero. */
  sexo: Expert["sexo"];
  /** O agente dono da arte, quando há um. O `nome` é o do agente no corpus (o `name` de
      library/agents/<slug>.md) ou, para quem só existe na vitrine, o de `crew.experts`. */
  agente?: { id: string; nome: string };
}

const PASTA = "/assets/experts-aira-squad/webp";

/** O rosto: `<pasta>/avatars/<id>-avatar.webp`. */
export function avatarDoId(id: string): string {
  return `${PASTA}/avatars/${id}-avatar.webp`;
}

/** O corpo inteiro, pelo mesmo basename: `<pasta>/<id>.webp`. */
export function corpoDoId(id: string): string {
  return `${PASTA}/${id}.webp`;
}

/** Como a arte se apresenta na biblioteca: o nome do agente dono ou, sem dono, o código. */
export function nomeDaArte(arte: ArteDeAvatar): string {
  return arte.agente?.nome ?? arte.id;
}

/** As 82 artes, em ordem de código. As 17 sem dono do fim de cada letra (`h-034`…`h-045`,
    `m-033`…`m-037`) vieram do lote de 05/10 que não repetia cara nenhuma do acervo. */
export const ARTES: readonly ArteDeAvatar[] = [
  { id: "h-001", sexo: "Masculino", agente: { id: "antropologo-especulativo", nome: "Antropólogo Especulativo" } },
  { id: "h-002", sexo: "Masculino", agente: { id: "arquiteto-de-dados-e-plataforma-de-ia", nome: "Arquiteto de Dados e Plataforma de IA" } },
  { id: "h-003", sexo: "Masculino", agente: { id: "arquiteto-de-dados-ia", nome: "Arquiteto de Dados e IA" } },
  { id: "h-004", sexo: "Masculino", agente: { id: "catalisador-criativo", nome: "Catalisador Criativo" } },
  { id: "h-005", sexo: "Masculino", agente: { id: "consumidor-desbancarizado", nome: "Consumidor Desbancarizado" } },
  { id: "h-006", sexo: "Masculino", agente: { id: "cooperado", nome: "Cooperado" } },
  { id: "h-007", sexo: "Masculino" },
  { id: "h-008", sexo: "Masculino", agente: { id: "diretor-financeiro", nome: "Diretor Financeiro (CFO)" } },
  { id: "h-009", sexo: "Masculino", agente: { id: "encarregado-de-compliance-e-riscos", nome: "Encarregado de Compliance e Riscos" } },
  { id: "h-010", sexo: "Masculino", agente: { id: "especialista-de-ciberseguranca-e-resiliencia", nome: "Especialista de Cibersegurança e Resiliência" } },
  { id: "h-011", sexo: "Masculino", agente: { id: "especialista-de-credito-pj-e-garantias", nome: "Especialista de Crédito PJ e Garantias" } },
  { id: "h-012", sexo: "Masculino", agente: { id: "especialista-de-estrategia-de-ia", nome: "Especialista de Estratégia de IA" } },
  { id: "h-013", sexo: "Masculino", agente: { id: "especialista-de-excelencia-operacional", nome: "Especialista de Excelência Operacional" } },
  { id: "h-014", sexo: "Masculino", agente: { id: "especialista-de-prevencao-a-fraudes", nome: "Especialista de Prevenção a Fraudes" } },
  { id: "h-015", sexo: "Masculino", agente: { id: "especialista-de-risco-climatico", nome: "Especialista de Risco Climático" } },
  { id: "h-016", sexo: "Masculino", agente: { id: "especialista-de-setor-financeiro", nome: "Especialista de Setor Financeiro" } },
  { id: "h-017", sexo: "Masculino", agente: { id: "especialista-de-threat-intelligence", nome: "Especialista de Threat Intelligence" } },
  { id: "h-018", sexo: "Masculino", agente: { id: "especialista-de-viabilidade", nome: "Especialista de Viabilidade" } },
  { id: "h-019", sexo: "Masculino", agente: { id: "especialista-de-wealth-e-investimentos", nome: "Especialista de Wealth e Investimentos" } },
  { id: "h-020", sexo: "Masculino", agente: { id: "especialista-em-parcerias-e-ecossistema", nome: "Especialista em Parcerias & Ecossistema" } },
  { id: "h-021", sexo: "Masculino", agente: { id: "especialista-em-subscricao-auto", nome: "Especialista em Subscrição Auto" } },
  { id: "h-022", sexo: "Masculino", agente: { id: "expert-em-tecnologia", nome: "Expert em Tecnologia" } },
  { id: "h-023", sexo: "Masculino" },
  { id: "h-024", sexo: "Masculino", agente: { id: "facilitador", nome: "Facilitador" } },
  { id: "h-025", sexo: "Masculino", agente: { id: "ficcionista-especulativo", nome: "Ficcionista Especulativo" } },
  { id: "h-026", sexo: "Masculino", agente: { id: "historiador-de-longa-duracao", nome: "Historiador de Longa Duração" } },
  { id: "h-027", sexo: "Masculino", agente: { id: "patrocinador-executivo-de-inovacao", nome: "Patrocinador Executivo de Inovação" } },
  { id: "h-028", sexo: "Masculino", agente: { id: "regulador-do-bcb", nome: "Regulador do BCB" } },
  { id: "h-029", sexo: "Masculino" },
  { id: "h-030", sexo: "Masculino" },
  { id: "h-031", sexo: "Masculino", agente: { id: "analista-de-custos-e-roi", nome: "Analista de Custos e ROI" } },
  { id: "h-032", sexo: "Masculino", agente: { id: "especialista-atuarial-e-de-seguros", nome: "Especialista Atuarial e de Seguros" } },
  { id: "h-033", sexo: "Masculino", agente: { id: "especialista-em-integracao-bancaria", nome: "Especialista em Integração Bancária" } },
  { id: "h-034", sexo: "Masculino", agente: { id: "estrategista-de-distribuicao", nome: "Estrategista de Distribuição" } },
  { id: "h-035", sexo: "Masculino" },
  { id: "h-036", sexo: "Masculino" },
  { id: "h-037", sexo: "Masculino" },
  { id: "h-038", sexo: "Masculino" },
  { id: "h-039", sexo: "Masculino" },
  { id: "h-040", sexo: "Masculino" },
  { id: "h-041", sexo: "Masculino", agente: { id: "especialista-em-conformidade-da-cobranca", nome: "Especialista em Conformidade da Cobrança" } },
  { id: "h-042", sexo: "Masculino" },
  { id: "h-043", sexo: "Masculino" },
  { id: "h-044", sexo: "Masculino", agente: { id: "arquiteto-de-solucao", nome: "Arquiteto de Solução" } },
  { id: "h-045", sexo: "Masculino" },
  { id: "m-001", sexo: "Feminino", agente: { id: "analisador-de-padroes", nome: "Analisador de Padrões" } },
  { id: "m-002", sexo: "Feminino", agente: { id: "analista-de-mercado", nome: "Analista de Mercado" } },
  { id: "m-003", sexo: "Feminino" },
  { id: "m-004", sexo: "Feminino", agente: { id: "avaliador-critico", nome: "Avaliador Crítico" } },
  { id: "m-005", sexo: "Feminino", agente: { id: "cientista-de-sistemas-complexos", nome: "Cientista de Sistemas Complexos" } },
  { id: "m-006", sexo: "Feminino" },
  { id: "m-007", sexo: "Feminino", agente: { id: "design-thinker", nome: "Design Thinker" } },
  { id: "m-008", sexo: "Feminino", agente: { id: "encarregado-de-protecao-de-dados", nome: "Encarregado de Proteção de Dados" } },
  { id: "m-009", sexo: "Feminino", agente: { id: "especialista-de-automacao-inteligente", nome: "Especialista de Automação Inteligente" } },
  { id: "m-010", sexo: "Feminino", agente: { id: "especialista-de-confiabilidade-e-validacao-cruzada", nome: "Especialista de Confiabilidade e Validação Cruzada" } },
  { id: "m-011", sexo: "Feminino", agente: { id: "especialista-de-cooperativismo-financeiro", nome: "Especialista de Cooperativismo Financeiro" } },
  { id: "m-012", sexo: "Feminino", agente: { id: "especialista-de-credito-inclusivo", nome: "Especialista de Crédito Inclusivo" } },
  { id: "m-013", sexo: "Feminino", agente: { id: "especialista-de-financas-sustentaveis", nome: "Especialista de Finanças Sustentáveis" } },
  { id: "m-014", sexo: "Feminino", agente: { id: "especialista-de-gestao-de-mudanca", nome: "Especialista de Gestão de Mudança" } },
  { id: "m-015", sexo: "Feminino", agente: { id: "especialista-de-governanca-de-portfolio", nome: "Especialista de Governança de Portfólio de Inovação" } },
  { id: "m-016", sexo: "Feminino", agente: { id: "especialista-de-governanca-e-etica-de-ia", nome: "Especialista de Governança e Ética de IA" } },
  { id: "m-017", sexo: "Feminino", agente: { id: "especialista-de-personalizacao-em-escala", nome: "Especialista de Personalização em Escala" } },
  { id: "m-018", sexo: "Feminino", agente: { id: "especialista-de-setor-telecom", nome: "Especialista de Setor Telecom" } },
  { id: "m-019", sexo: "Feminino", agente: { id: "especialista-em-regulacao-do-bcb", nome: "Especialista em Regulação do BCB" } },
  { id: "m-020", sexo: "Feminino", agente: { id: "estrategista-de-negocio", nome: "Estrategista de Negócio" } },
  { id: "m-021", sexo: "Feminino", agente: { id: "gestora-de-risco-e-compliance", nome: "Gestora de Risco e Compliance" } },
  { id: "m-022", sexo: "Feminino", agente: { id: "lider-de-operacoes-de-back-office", nome: "Líder de Operações de Back-office" } },
  { id: "m-023", sexo: "Feminino" },
  { id: "m-024", sexo: "Feminino", agente: { id: "pesquisador-de-design", nome: "Pesquisador de Design" } },
  { id: "m-025", sexo: "Feminino" },
  { id: "m-026", sexo: "Feminino", agente: { id: "cliente-usuario", nome: "Cliente / Usuário" } },
  { id: "m-027", sexo: "Feminino", agente: { id: "tesoureiro-de-pme", nome: "Tesoureiro de PME" } },
  { id: "m-028", sexo: "Feminino", agente: { id: "parceiro-comercial", nome: "Parceiro Comercial / Canal" } },
  { id: "m-029", sexo: "Feminino", agente: { id: "regulador-compliance", nome: "Regulador / Compliance" } },
  { id: "m-030", sexo: "Feminino", agente: { id: "segurado", nome: "Segurado" } },
  { id: "m-031", sexo: "Feminino", agente: { id: "especialista-em-cobranca-bancaria", nome: "Especialista em Cobrança Bancária" } },
  { id: "m-032", sexo: "Feminino", agente: { id: "lider-de-operacoes", nome: "Líder de Operações" } },
  { id: "m-033", sexo: "Feminino", agente: { id: "analista-do-canal-corretor", nome: "Analista do Canal Corretor" } },
  { id: "m-034", sexo: "Feminino" },
  { id: "m-035", sexo: "Feminino", agente: { id: "especialista-em-produto-auto", nome: "Especialista em Produto Auto" } },
  { id: "m-036", sexo: "Feminino", agente: { id: "analista-de-voz-da-cobranca", nome: "Analista de Voz da Cobrança" } },
  { id: "m-037", sexo: "Feminino", agente: { id: "especialista-em-analise-de-fala", nome: "Especialista em Análise de Fala" } },
];
