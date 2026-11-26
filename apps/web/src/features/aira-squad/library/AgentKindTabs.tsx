import { AGENT_ARCHIVED_TAB, AGENT_TABS } from "./library-nav";
import { SectionTabs } from "./SectionTabs";
import type { AgentsTab } from "../types";

/**
 * A barra Todos · Especialistas · Stakeholders · Personas do cabeçalho da seção Agentes.
 *
 * É o controle do `agentTab` que o `AgentsExplorer` recebe — ele filtra a
 * galeria e o painel por ela, e a prop já se descrevia como "controlada pelo
 * header". Fora do `LibraryView` porque a aba Agentes do compor passou a ter o
 * mesmo cabeçalho (2026-09-05): antes ela fixava `DEFAULT_AGENT_TAB` e não
 * havia como chegar em stakeholder nem em persona sem sair da rota de edição.
 *
 * O desenho da barra saiu daqui em 2026-09-08 e virou o `SectionTabs`, que
 * Squads passou a usar também. Este componente segue existindo porque tem dois
 * chamadores (a biblioteca e o compor) e é ele quem amarra a barra ao eixo
 * `AgentsTab`.
 */
export function AgentKindTabs({
  value,
  onChange,
  comArquivados = false,
}: {
  value: AgentsTab;
  onChange: (tab: AgentsTab) => void;
  /** Acrescenta Arquivados no fim (Squad Studio, só para quem autora, 15/10). */
  comArquivados?: boolean;
}) {
  const tabs = comArquivados ? [...AGENT_TABS, AGENT_ARCHIVED_TAB] : AGENT_TABS;
  return <SectionTabs tabs={tabs} value={value} onChange={onChange} ariaLabel="Tipo de agente" />;
}
