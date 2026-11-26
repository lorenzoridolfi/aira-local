// @mock — remove when real API is connected
import type { Member, Execution, AIModel } from "@/features/settings/types";

// Customer-* members usam @corp.com pra contrastar com MJV internos
// (@mjv.com.br). Mock genérico — em produção cada tenant tem seu domínio.
export const MOCK_MEMBERS: Member[] = [
  { id: "1", full_name: "Ana Costa", email: "ana.costa@corp.com", role: "customer-admin", last_access_at: "2026-04-29T14:22:00.000Z", status: "active" },
  { id: "2", full_name: "Carlos Silva", email: "carlos.silva@corp.com", role: "customer-member", last_access_at: "2026-04-28T19:05:00.000Z", status: "active" },
  { id: "3", full_name: "Marina Oliveira", email: "marina.oliveira@corp.com", role: "customer-member", last_access_at: null, status: "active" },
  { id: "4", full_name: "Beatriz Lima", email: "beatriz.lima@corp.com", role: "customer-member", last_access_at: "2026-03-12T10:00:00.000Z", status: "inactive" },
];

/**
 * Equipe interna MJV — o exemplo da tela "Internos".
 *
 * Separado do `MOCK_MEMBERS` de propósito: aquele é de tenant CLIENTE
 * (`customer-*`, `@corp.com`) e mostrá-lo aqui poria gente de cliente na lista
 * de internos. Aqui são `mjv-*` e `@mjv.com.br`, que é a distinção que o
 * comentário do topo deste arquivo já anunciava.
 */
export const MOCK_INTERNAL_MEMBERS: Member[] = [
  { id: "i1", full_name: "Franklin Silvério", email: "franklin.silverio@mjv.com.br", role: "mjv-admin", last_access_at: "2026-09-02T18:40:00.000Z", status: "active" },
  { id: "i2", full_name: "Renata Prado", email: "renata.prado@mjv.com.br", role: "mjv-member", last_access_at: "2026-09-01T11:12:00.000Z", status: "active" },
  { id: "i3", full_name: "Diego Antunes", email: "diego.antunes@mjv.com.br", role: "mjv-member", last_access_at: "2026-08-28T09:30:00.000Z", status: "active" },
  { id: "i4", full_name: "Camila Nogueira", email: "camila.nogueira@mjv.com.br", role: "mjv-member", last_access_at: null, status: "active" },
  { id: "i5", full_name: "Otávio Bastos", email: "otavio.bastos@mjv.com.br", role: "mjv-member", last_access_at: "2026-06-14T16:05:00.000Z", status: "inactive" },
];

export const MOCK_USAGE = {
  totalStudies: 12,
  totalPersonas: 87,
  totalHours: 34.5,
};

export const MOCK_EXECUTIONS: Execution[] = [
  { id: "1", study_name: "Pesquisa Hábitos Digitais", date: "2026-04-09T14:30:00", duration: "2h 15min", status: "concluido" },
  { id: "2", study_name: "Teste Conceito App Saúde", date: "2026-04-08T09:00:00", duration: "4h 42min", status: "concluido" },
  { id: "3", study_name: "Segmentação Financeira", date: "2026-04-07T16:20:00", duration: "1h 30min", status: "em_andamento" },
  { id: "4", study_name: "Percepção de Marca – Bebidas", date: "2026-04-06T11:00:00", duration: "3h 10min", status: "erro" },
  { id: "5", study_name: "Comportamento E-commerce", date: "2026-04-05T08:45:00", duration: "2h 50min", status: "concluido" },
];

export const MOCK_MODELS: AIModel[] = [
  { id: "gpt-4o", provider: "OpenAI", name: "GPT-4o", apiKey: "sk-proj-...abc", baseUrl: "https://api.openai.com/v1", maxTokens: 4096, enabled: true },
  { id: "gpt-4o-mini", provider: "OpenAI", name: "GPT-4o mini", apiKey: "sk-proj-...abc", baseUrl: "https://api.openai.com/v1", maxTokens: 4096, enabled: true },
  { id: "claude-opus", provider: "Anthropic", name: "Claude Opus", apiKey: "sk-ant-...xyz", baseUrl: "https://api.anthropic.com/v1", maxTokens: 4096, enabled: true },
  { id: "claude-sonnet", provider: "Anthropic", name: "Claude Sonnet", apiKey: "sk-ant-...xyz", baseUrl: "https://api.anthropic.com/v1", maxTokens: 4096, enabled: false },
  { id: "gemini-pro", provider: "Google", name: "Gemini Pro", apiKey: "AIza...def", baseUrl: "https://generativelanguage.googleapis.com/v1", maxTokens: 8192, enabled: false },
];
