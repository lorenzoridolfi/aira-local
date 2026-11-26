// Hook de storage das mensagens de e-mail (cenários do tab "Sistema").
// Modelo: (scenarioId, locale) → EmailMessage { subject, body_html, cta_label }.
// scenarioId segue convenção `domain.entity.action[.qualifier]`
// (ex: `auth.password.reset`, `billing.invoice.overdue.d7`).
// O eixo "perfil" não está no storage — cenários divergentes por perfil
// têm scenarioIds próprios (ex: `onboarding.reminder.password` vs `.sso`).
// body_html é editado pelo Tiptap (rich text); subject e cta_label são
// inputs simples.

// Padrão stale-while-revalidate: cache local (Map) de overrides por (scenario, locale).
// getMessage é síncrono — retorna do cache se disponível, senão dispara fetch
// em background e retorna o default como placeholder. Na próxima renderização
// (após setState), retorna o dado real da API.
// setMessage → PUT /admin/email-messages + atualiza cache.
// resetMessage → DELETE /admin/email-messages/:scenario/:locale + remove do cache.

import { useCallback, useRef, useState } from 'react';
import { getDefaultMessage } from '../lib/email-template-defaults';
import type { EmailLocale, EmailMessage } from '../types/email-template';
import { useAuth } from '@/providers/AuthProvider';

const apiBase = import.meta.env.VITE_API_URL ?? 'http://localhost:3000';
const adminBase = `${apiBase}/app`;

// null  = sem override confirmado pela API (usar default)
// undefined = não carregado ainda (fetch pendente)
type OverrideCache = Map<string, EmailMessage | null>;

export interface UseEmailTemplates {
  getMessage: (scenarioId: string, locale: EmailLocale) => EmailMessage;
  setMessage: (scenarioId: string, locale: EmailLocale, message: EmailMessage) => Promise<void>;
  resetMessage: (scenarioId: string, locale: EmailLocale) => Promise<void>;
  hasOverride: (scenarioId: string, locale: EmailLocale) => boolean;
}

export function useEmailTemplates(): UseEmailTemplates {
  const { accessToken } = useAuth();
  const [cache, setCache] = useState<OverrideCache>(() => new Map());
  // Evita fetches duplicados para a mesma chave enquanto o primeiro ainda não resolveu.
  const loadingRef = useRef(new Set<string>());

  const cacheKey = (scenarioId: string, locale: string) => `${scenarioId}::${locale}`;

  const getMessage = useCallback(
    (scenarioId: string, locale: EmailLocale): EmailMessage => {
      const key = cacheKey(scenarioId, locale);
      const cached = cache.get(key);

      if (cached !== undefined) {
        // null = sem override → retorna default
        return cached ?? getDefaultMessage(scenarioId, locale);
      }

      // Não carregado ainda — dispara fetch em background e retorna default temporariamente.
      // Na próxima renderização (após setCache), o componente receberá o dado real.
      if (!loadingRef.current.has(key)) {
        loadingRef.current.add(key);
        fetch(
          `${adminBase}/admin/email-messages?scenario=${encodeURIComponent(scenarioId)}&locale=${encodeURIComponent(locale)}`,
          { headers: { Authorization: `Bearer ${accessToken ?? ''}` } },
        )
          .then(async (res) => {
            if (res.status === 404) {
              setCache((prev) => new Map(prev).set(key, null));
              return;
            }
            if (!res.ok) return;
            const data = (await res.json()) as {
              scenarioId: string;
              locale: string;
              subject: string;
              bodyHtml: string; // backend retorna camelCase
              ctaLabel: string;
              isDefault: boolean;
            };
            // Mapeia camelCase (API) → snake_case (frontend EmailMessage)
            const msg: EmailMessage = {
              subject: data.subject,
              body_html: data.bodyHtml,
              cta_label: data.ctaLabel,
            };
            // isDefault = true significa que não há override real; trata como null.
            setCache((prev) => new Map(prev).set(key, data.isDefault ? null : msg));
          })
          .catch(() => {
            // Em caso de falha de rede, marca como null para usar o default.
            setCache((prev) => new Map(prev).set(key, null));
          })
          .finally(() => {
            loadingRef.current.delete(key);
          });
      }

      return getDefaultMessage(scenarioId, locale);
    },
    [cache],
  );

  const setMessage = useCallback(
    async (scenarioId: string, locale: EmailLocale, message: EmailMessage): Promise<void> => {
      await fetch(
        `${adminBase}/admin/email-messages?scenario=${encodeURIComponent(scenarioId)}&locale=${encodeURIComponent(locale)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken ?? ''}` },
          // Converte snake_case (frontend) → camelCase (API)
          body: JSON.stringify({
            subject: message.subject,
            bodyHtml: message.body_html,
            ctaLabel: message.cta_label,
          }),
        },
      );
      const key = cacheKey(scenarioId, locale);
      setCache((prev) => new Map(prev).set(key, message));
    },
    [],
  );

  const resetMessage = useCallback(
    async (scenarioId: string, locale: EmailLocale): Promise<void> => {
      await fetch(
        `${adminBase}/admin/email-messages/${encodeURIComponent(scenarioId)}/${encodeURIComponent(locale)}`,
        { method: 'DELETE', headers: { Authorization: `Bearer ${accessToken ?? ''}` } },
      );
      const key = cacheKey(scenarioId, locale);
      // null = sem override; próximo getMessage retornará o default.
      setCache((prev) => new Map(prev).set(key, null));
    },
    [],
  );

  const hasOverride = useCallback(
    (scenarioId: string, locale: EmailLocale): boolean => {
      const cached = cache.get(cacheKey(scenarioId, locale));
      return cached !== undefined && cached !== null;
    },
    [cache],
  );

  return { getMessage, setMessage, resetMessage, hasOverride };
}
