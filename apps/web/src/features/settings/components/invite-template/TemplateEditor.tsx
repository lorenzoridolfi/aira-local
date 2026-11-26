import { RotateCcw } from 'lucide-react';
import { Button } from '@aira/ui/components/button';
import { Label } from '@aira/ui/components/label';
import type { InviteProfile, InviteTemplate } from '@/types/invite-template';
import { HighlightedInput, HighlightedTextarea } from './HighlightedField';

interface TemplateEditorProps {
  template: InviteTemplate;
  /** Role atual — controlada pelo SettingsView (role tabs ficam fora). */
  profile: InviteProfile;
  onChange: (next: InviteTemplate) => void;
  onReset: () => void;
  onSave: () => void;
  /** Draft difere do salvo — habilita o CTA Salvar. */
  isDirty: boolean;
  /** Salvo difere do default — habilita Restaurar padrão. */
  canReset: boolean;
}

export function TemplateEditor({
  template,
  profile,
  onChange,
  onReset,
  onSave,
  isDirty,
  canReset,
}: TemplateEditorProps) {
  const update = (patch: Partial<InviteTemplate>) => onChange({ ...template, ...patch });

  const greetingKey = `greeting_${profile}` as const;
  const titleKey = `title_${profile}` as const;
  const bodyKey = `body_${profile}` as const;
  const ctaKey = `cta_label_${profile}` as const;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tpl-greeting">Saudação</Label>
        <HighlightedInput
          id="tpl-greeting"
          value={template[greetingKey]}
          onChange={(e) => update({ [greetingKey]: e.target.value })}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tpl-title">Título</Label>
        <HighlightedInput
          id="tpl-title"
          value={template[titleKey]}
          onChange={(e) => update({ [titleKey]: e.target.value })}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tpl-body">Corpo</Label>
        <HighlightedTextarea
          id="tpl-body"
          value={template[bodyKey]}
          onChange={(e) => update({ [bodyKey]: e.target.value })}
          rows={8}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="tpl-cta">Texto do botão</Label>
        <HighlightedInput
          id="tpl-cta"
          value={template[ctaKey]}
          onChange={(e) => update({ [ctaKey]: e.target.value })}
        />
      </div>

      {/* Ações — Salvar manual; sem auto-save. Restaurar à esquerda
          (destrutivo, secundário); Salvar à direita (CTA primário,
          disabled quando não há mudanças vs salvo). */}
      <div className="flex items-center justify-between gap-2 pt-2">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={onReset}
          disabled={!canReset}
        >
          <RotateCcw />
          Restaurar padrão
        </Button>
        <Button
          type="button"
          size="xs"
          onClick={onSave}
          disabled={!isDirty}
        >
          Salvar
        </Button>
      </div>

      {/* Disclaimer — espelha o padrão do EmailScenarioEditor. */}
      <p className="text-[10px] text-muted-foreground/60 leading-relaxed">
        Variáveis entre <code className="font-mono">{`{{...}}`}</code> são interpoladas pelo
        backend no envio. Mudanças só são persistidas ao clicar em Salvar.
      </p>
    </div>
  );
}
