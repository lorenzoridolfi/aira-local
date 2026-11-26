// Hook do catálogo editável de cenários de e-mail.
//
// Fonte de verdade: GET /admin/email-scenarios (backend).
// O catálogo estático local (EMAIL_SCENARIOS_BY_SECTION) é usado apenas
// como fallback visual enquanto o fetch inicial não resolve.
//
// Operações:
// - togglePause → PATCH /admin/email-scenarios/:id { paused }
// - remove      → DELETE /admin/email-scenarios/:id
// - create      → POST /admin/email-scenarios
// - reset       → recarrega do backend (útil em demo/testes)

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  EMAIL_SCENARIOS_BY_SECTION,
  type EmailScenarioRef,
  type EmailSectionId,
} from '../lib/email-scenarios';
import { useAuth } from '@/providers/AuthProvider';

const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const adminBase = `${apiBase}/app`;

export type SystemSectionId = Exclude<EmailSectionId, 'template'>;

interface ApiScenario {
  id: string;
  label: string;
  section: string;
  applicableProfiles: string[];
  paused: boolean;
  isCustom: boolean;
  hasOverride: boolean;
}

export interface UseEmailScenarios {
  /** Catálogo mergeado por seção — fonte de verdade vem do backend. */
  scenariosBySection: Record<EmailSectionId, EmailScenarioRef[]>;
  isPaused: (scenarioId: string) => boolean;
  isCustom: (scenarioId: string) => boolean;
  togglePause: (scenarioId: string) => Promise<boolean>;
  remove: (scenarioId: string) => Promise<void>;
  create: (section: SystemSectionId, scenario: EmailScenarioRef) => Promise<void>;
  loading: boolean;
  /** Recarrega o catálogo do backend (útil em demo/testes — não exposto na UI hoje). */
  reset: () => void;
}

export function useEmailScenarios(): UseEmailScenarios {
  const { accessToken } = useAuth();
  const [scenarios, setScenarios] = useState<ApiScenario[]>([]);
  const [loading, setLoading] = useState(true);

  const authHeaders = useCallback(
    () => ({ Authorization: `Bearer ${accessToken ?? ''}` }),
    [accessToken],
  );

  const load = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    try {
      const res = await fetch(`${adminBase}/admin/email-scenarios`, {
        headers: authHeaders(),
      });
      if (res.ok) {
        const data = (await res.json()) as ApiScenario[];
        setScenarios(data);
      }
    } catch {
      // Mantém o estado anterior em caso de falha de rede.
    } finally {
      setLoading(false);
    }
  }, [accessToken, authHeaders]);

  useEffect(() => {
    // O callback do effect não pode ser async (mudaria a semântica do cleanup),
    // então a rejeição é tratada aqui. `load` já absorve a falha de rede; este
    // catch cobre o inesperado para não virar unhandled rejection.
    load().catch(() => {
      // Mantém o estado anterior em caso de falha.
    });
  }, [load]);

  // Fallback para o catálogo estático enquanto o fetch inicial não resolve.
  // Após o carregamento, a API passa a ser a fonte de verdade.
  const scenariosBySection = useMemo<Record<EmailSectionId, EmailScenarioRef[]>>(() => {
    if (loading && scenarios.length === 0) {
      return {
        template: [...EMAIL_SCENARIOS_BY_SECTION.template],
        notifications: [...EMAIL_SCENARIOS_BY_SECTION.notifications],
        security: [...EMAIL_SCENARIOS_BY_SECTION.security],
        billing: [...EMAIL_SCENARIOS_BY_SECTION.billing],
      };
    }
    const out: Record<EmailSectionId, EmailScenarioRef[]> = {
      template: [],
      notifications: [],
      security: [],
      billing: [],
    };
    for (const s of scenarios) {
      const section = s.section as EmailSectionId;
      if (out[section]) {
        out[section].push({
          id: s.id,
          label: s.label,
          trigger: '',
          applicableProfiles: s.applicableProfiles as EmailScenarioRef['applicableProfiles'],
        });
      }
    }
    return out;
  }, [scenarios, loading]);

  const isPaused = useCallback(
    (id: string) => scenarios.find((s) => s.id === id)?.paused ?? false,
    [scenarios],
  );

  const isCustom = useCallback(
    (id: string) => scenarios.find((s) => s.id === id)?.isCustom ?? false,
    [scenarios],
  );

  const togglePause = useCallback(
    async (scenarioId: string): Promise<boolean> => {
      const current = scenarios.find((s) => s.id === scenarioId);
      const nextPaused = !(current?.paused ?? false);
      await fetch(`${adminBase}/admin/email-scenarios/${encodeURIComponent(scenarioId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({ paused: nextPaused }),
      });
      setScenarios((prev) =>
        prev.map((s) => (s.id === scenarioId ? { ...s, paused: nextPaused } : s)),
      );
      return nextPaused;
    },
    [scenarios, authHeaders],
  );

  const remove = useCallback(async (scenarioId: string): Promise<void> => {
    await fetch(`${adminBase}/admin/email-scenarios/${encodeURIComponent(scenarioId)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    setScenarios((prev) => prev.filter((s) => s.id !== scenarioId));
  }, [authHeaders]);

  const create = useCallback(
    async (section: SystemSectionId, scenario: EmailScenarioRef): Promise<void> => {
      const res = await fetch(`${adminBase}/admin/email-scenarios`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders() },
        body: JSON.stringify({
          id: scenario.id,
          label: scenario.label,
          section,
          applicableProfiles: scenario.applicableProfiles,
        }),
      });
      if (res.ok) {
        const created = (await res.json()) as ApiScenario;
        setScenarios((prev) => [...prev, created]);
      }
    },
    [authHeaders],
  );

  const reset = useCallback(() => {
    // `reset` é síncrono por contrato (UseEmailScenarios.reset: () => void), então
    // a promessa de `load` é encerrada aqui em vez de propagada ao chamador.
    load().catch(() => {
      // Mantém o estado anterior em caso de falha.
    });
  }, [load]);

  return {
    scenariosBySection,
    isPaused,
    isCustom,
    togglePause,
    remove,
    create,
    loading,
    reset,
  };
}
