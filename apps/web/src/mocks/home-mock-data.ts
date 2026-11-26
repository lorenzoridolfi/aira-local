// @mock — remove when real API is connected
import type { Workspace } from "@/features/workspaces/types";

// Modelo C: tenantIds=[] e allClients=false → interno da MJV; allClients=true →
// todos os clientes; senão, só os tenants listados.
export const MOCK_WORKSPACES: Workspace[] = [
  { id: "mock-1", name: "Marketing Q2 2026", color: "#8b5cf6", icon: "Megaphone", rag_status: "has_artifacts", artifact_ids: [], created_at: "2026-03-15T10:00:00Z", updated_at: "2026-04-08T14:20:00Z" },
  { id: "mock-2", name: "Pesquisa de Produto", color: "#0ea5e9", icon: "FlaskConical", rag_status: "has_artifacts", artifact_ids: [], created_at: "2026-03-10T09:00:00Z", updated_at: "2026-04-05T11:45:00Z", allClients: true },
  { id: "mock-3", name: "Expansão Internacional", color: "#f59e0b", icon: "Globe", rag_status: "empty", artifact_ids: [], created_at: "2026-02-28T16:00:00Z", updated_at: "2026-04-02T09:30:00Z", tenantIds: ["tenant-itau"] },
  { id: "mock-4", name: "Retenção de Clientes", color: "#10b981", icon: "Heart", rag_status: "has_artifacts", artifact_ids: [], created_at: "2026-02-20T13:00:00Z", updated_at: "2026-03-30T17:10:00Z", tenantIds: ["tenant-itau", "tenant-vibra"] },
  { id: "mock-5", name: "Estratégia de Preços", color: "#ef4444", icon: "TrendingUp", rag_status: "empty", artifact_ids: [], created_at: "2026-02-12T08:00:00Z", updated_at: "2026-03-28T15:00:00Z" },
];

// Espaços-produto MJV (Jornada CX, Colab, Radar) — disponíveis a todos os clientes
// (allClients). Data-backed pra ganharem menu ⋮ e rótulo de associação.
export const MOCK_MJV_SPACES: Workspace[] = [
  { id: "mjv-jornada-cx", name: "Jornada CX", kind: "mjv-variant", allClients: true, color: "#8b5cf6", rag_status: "has_sources", artifact_ids: [], created_at: "2026-03-01T10:00:00Z", updated_at: "2026-04-18T10:00:00Z" },
  { id: "mjv-colab", name: "Colab", kind: "mjv-variant", allClients: true, color: "#6366f1", rag_status: "has_sources", artifact_ids: [], created_at: "2026-03-01T10:00:00Z", updated_at: "2026-04-12T10:00:00Z" },
  { id: "radar-aira-insights", name: "Radar Flint Insights", kind: "mjv-trend", allClients: true, color: "#a855f7", rag_status: "has_sources", artifact_ids: [], created_at: "2026-03-01T10:00:00Z", updated_at: "2026-04-03T10:00:00Z" },
];
