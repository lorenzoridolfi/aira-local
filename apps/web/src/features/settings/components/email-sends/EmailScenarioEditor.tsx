import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@aira/ui/components/button';
import { Label } from '@aira/ui/components/label';
import { Heading } from '@aira/ui/components/heading';
import { FlintLogo } from '@aira/ui/components/flint-logo';
import { MinimalTiptapEditor } from '@/components/ui/minimal-tiptap';
import {
  type EmailLocale,
  type EmailMessage,
  type EmailProfile,
  PROFILE_LABEL,
} from '../../types/email-template';
import { useEmailTemplates } from '../../hooks/use-email-templates';
import { getDefaultMessage } from '../../lib/email-template-defaults';
import type { EmailScenarioRef } from '../../lib/email-scenarios';
import { HighlightedInput } from '../invite-template/HighlightedField';

interface EmailScenarioEditorProps {
  scenario: EmailScenarioRef;
  locale: EmailLocale;
}

function describeAudience(profiles: readonly EmailProfile[]): string {
  const labels = profiles.map((p) => PROFILE_LABEL[p]);
  if (labels.length === 0) return '—';
  if (labels.length === 1) return labels[0];
  if (labels.length === 2) return `${labels[0]} e ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')} e ${labels[labels.length - 1]}`;
}

/**
 * Editor de mensagem de um cenário em layout Gmail-like:
 * - Assunto (label + input single-line, no topo)
 * - Corpo (rich text via Minimal Tiptap)
 * - Footer com Restaurar + Salvar (manual; sem auto-save)
 *
 * Storage é (scenario, locale) → EmailMessage { subject, body_html, cta_label }.
 * Mantemos um `draft` local que só persiste em localStorage no clique de
 * Salvar. Trocar de cenário/locale rehidrata o draft com a mensagem salva.
 * Variáveis `{{...}}` permanecem como texto puro dentro do HTML.
 */
export function EmailScenarioEditor({ scenario, locale }: EmailScenarioEditorProps) {
  const { getMessage, setMessage, resetMessage, hasOverride } = useEmailTemplates();
  const saved = getMessage(scenario.id, locale);
  const overridden = hasOverride(scenario.id, locale);

  const [draft, setDraft] = useState<EmailMessage>(saved);

  // Re-sync ao trocar de cenário ou locale: draft = mensagem salva.
  // Evita carregar edições de um cenário em outro. Não depende de
  // `saved` direto pra não loopar a cada save.
  useEffect(() => {
    setDraft(getMessage(scenario.id, locale));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenario.id, locale]);

  const isDirty =
    draft.subject !== saved.subject ||
    draft.body_html !== saved.body_html ||
    draft.cta_label !== saved.cta_label;

  const update = (patch: Partial<EmailMessage>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleSave = async () => {
    try {
      await setMessage(scenario.id, locale, draft);
      toast.success('Mensagem salva');
    } catch {
      toast.error('Erro ao salvar mensagem');
    }
  };

  const handleReset = async () => {
    try {
      await resetMessage(scenario.id, locale);
      setDraft(getDefaultMessage(scenario.id, locale));
      toast.success('Mensagem restaurada ao padrão');
    } catch {
      toast.error('Erro ao restaurar mensagem');
    }
  };

  const audience = describeAudience(scenario.applicableProfiles);

  return (
    <div className="flex flex-col gap-4">
      {/* Contexto do cenário — explica objetivo, audiência e gatilho */}
      <header className="flex flex-col gap-1">
        <Heading variant="h6" as="h3">{scenario.label}</Heading>
        <p className="text-xs text-muted-foreground leading-relaxed">
          {scenario.trigger} Direcionado a{' '}
          <span className="text-foreground/80">{audience}</span>.
        </p>
      </header>

      {/* Composer Gmail-like */}
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`subject-${scenario.id}`}>Assunto</Label>
          <HighlightedInput
            id={`subject-${scenario.id}`}
            value={draft.subject}
            onChange={(e) => update({ subject: e.target.value })}
            placeholder="Linha do assunto"
          />
        </div>

        {/*
          key força remount ao trocar (scenario, locale) — necessário porque
          o MinimalTiptapEditor mantém estado interno do editor Tiptap e não
          re-hidrata `value` em mudanças de prop.
        */}
        <MinimalTiptapEditor
          key={`${scenario.id}-${locale}`}
          value={draft.body_html}
          onChange={(content) => update({ body_html: typeof content === 'string' ? content : '' })}
          output="html"
          placeholder="Escreva a mensagem…"
          className="bg-card"
          editorContentClassName="p-3 text-sm"
          footer={
            <div className="px-3 pb-3 pt-4">
              <FlintLogo variant="full" className="h-6 w-auto text-foreground" />
            </div>
          }
        />

        {/* Ações — Salvar manual; sem auto-save. Restaurar à esquerda
            (destrutivo, secundário); Salvar à direita (CTA primário,
            disabled quando não há mudanças vs salvo). */}
        <div className="flex items-center justify-between gap-2 pt-1">
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={handleReset}
            disabled={!overridden}
          >
            <RotateCcw />
            Restaurar padrão
          </Button>
          <Button
            type="button"
            size="xs"
            onClick={handleSave}
            disabled={!isDirty}
          >
            Salvar
          </Button>
        </div>
      </div>

      {/* Footer — disclaimer */}
      <p className="text-[10px] text-muted-foreground/60 leading-relaxed">
        Variáveis entre <code className="font-mono">{`{{...}}`}</code> são interpoladas pelo
        backend no envio. Mudanças só são persistidas ao clicar em Salvar.
      </p>
    </div>
  );
}
