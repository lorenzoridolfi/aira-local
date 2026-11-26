// @mock — fontes pré-atachadas por workspace (demo MJV).
// Exibidas no KnowledgePanel como `uploadedSources` quando o space abre.

import type { SourceType } from "./components/SourceItem";

interface MockWorkspaceSource {
  id: string;
  title: string;
  type: SourceType;
  size: string;
  isActive: boolean;
}

export const WORKSPACE_MOCK_SOURCES: Record<string, MockWorkspaceSource[]> = {
  "mjv-jornada-cx": [
    {
      id: "mjv-doc-1",
      title: "Projeto Mapeamento de Jornada_MJV_Relatório Final.md",
      type: "md",
      size: "50.7 KB",
      isActive: true,
    },
    {
      id: "mjv-doc-3",
      title: "Consolidado da Jornada AS IS e Ideias de Solução_B2B.md",
      type: "md",
      size: "15.6 KB",
      isActive: true,
    },
    {
      id: "mjv-doc-4",
      title: "Matriz Dor vs. Oportunidade de Valor por Perfil.md",
      type: "md",
      size: "12.0 KB",
      isActive: true,
    },
    {
      id: "mjv-doc-5",
      title: "Variáveis Adicionais de Diferenciação do Cliente.md",
      type: "md",
      size: "2.4 KB",
      isActive: true,
    },
  ],
  "ws-aderencia-auto-resolve": [
    {
      id: "quali-auto-resolve-md",
      title: "Quali-Auto-resolve.md",
      type: "md",
      size: "42.1 KB",
      isActive: true,
    },
  ],
  "radar-aira-insights": [
    {
      id: "radar-doc-1",
      title: "Report SXSW",
      type: "report",
      size: "4.8 MB",
      isActive: true,
    },
    {
      id: "radar-doc-2",
      title: "Report NRF",
      type: "report",
      size: "3.2 MB",
      isActive: true,
    },
    {
      id: "radar-doc-3",
      title: "Flint Insights Vibra",
      type: "sparkles",
      size: "1.1 MB",
      isActive: true,
    },
  ],
};

/** Retorna true se o workspace tem fontes predefinidas para abrir o painel por padrão. */
export function workspaceHasMockSources(workspaceId: string | undefined): boolean {
  if (!workspaceId) return false;
  return (WORKSPACE_MOCK_SOURCES[workspaceId]?.length ?? 0) > 0;
}

/**
 * Título do projeto exibido no SourceProjectGroup (accordion read-only) para
 * Spaces MJV. Só os IDs listados aqui renderizam as fontes mock como grupo
 * bloqueado — outros Spaces continuam com a lista flat editável.
 */
const LOCKED_PROJECT_TITLE: Record<string, string> = {
  "mjv-jornada-cx": "Projeto Jornada CX",
  "mjv-colab": "Projeto Colab",
  "radar-aira-insights": "Radar Flint Insights",
};

export function getLockedProjectTitle(workspaceId: string | undefined): string | undefined {
  if (!workspaceId) return undefined;
  return LOCKED_PROJECT_TITLE[workspaceId];
}
