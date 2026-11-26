import { useEffect, useState } from 'react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/shared/responsive-modal';
import { Button } from '@aira/ui/components/button';
import { Checkbox } from '@aira/ui/components/checkbox';
import { Input } from '@aira/ui/components/input';
import { Label } from '@aira/ui/components/label';
import { Textarea } from '@aira/ui/components/textarea';
import { trimHyphens } from '@/lib/slugify';
import type { EmailScenarioRef } from '../../lib/email-scenarios';
import type { EmailProfile } from '../../types/email-template';
import type { SystemSectionId } from '../../hooks/use-email-scenarios';

interface CreateScenarioDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Categoria onde o cenário será criado (vem do contexto do botão). */
  section: SystemSectionId | null;
  sectionLabel: string;
  /** IDs já em uso — evita colisão na geração automática. */
  existingIds: ReadonlySet<string>;
  onCreate: (section: SystemSectionId, scenario: EmailScenarioRef) => void;
}

// Perfis canônicos alinhados ao app_role (decisão C6 do design doc).
// mjv-admin é singleton, provisionado internamente — sem fluxo de e-mail.
const ROLE_OPTIONS: readonly { id: EmailProfile; label: string }[] = [
  { id: 'customer-admin', label: 'Admin do cliente' },
  { id: 'customer-member', label: 'Membro do cliente' },
  { id: 'mjv-member', label: 'Membro MJV' },
];

function slugify(text: string): string {
  const base = trimHyphens(
    text
      .toLowerCase()
      .normalize('NFD')
      .replaceAll(/[̀-ͯ]/g, '')
      .replaceAll(/[^a-z0-9._-]+/g, '-'),
  ).slice(0, 32);
  return base || 'cenario';
}

/**
 * Garante ID único: parte do slug do label e adiciona sufixo numérico
 * em caso de colisão (`aviso-fatura`, `aviso-fatura-2`, ...). O ID é
 * artefato técnico — não exposto na UI; existe pra (scenario, locale)
 * funcionar como chave de storage e backend.
 */
function uniqueIdFromLabel(label: string, taken: ReadonlySet<string>): string {
  const base = slugify(label);
  if (!taken.has(base)) return base;
  let n = 2;
  while (taken.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/**
 * Form de criação de cenário custom. ID é gerado automaticamente do
 * label (slug + sufixo se colidir) e não aparece pro user — admin pensa
 * em "nome do cenário", não em identificador técnico.
 *
 * Vai pra overlay local hoje; quando o backend integrar, swap o
 * `onCreate` por POST /admin/email-scenarios.
 */
export function CreateScenarioDialog({
  open,
  onOpenChange,
  section,
  sectionLabel,
  existingIds,
  onCreate,
}: CreateScenarioDialogProps) {
  const [label, setLabel] = useState('');
  const [trigger, setTrigger] = useState('');
  const [profiles, setProfiles] = useState<Set<EmailProfile>>(new Set<EmailProfile>(['customer-admin']));

  // Reset ao fechar
  useEffect(() => {
    if (!open) {
      setLabel('');
      setTrigger('');
      setProfiles(new Set<EmailProfile>(['customer-admin']));
    }
  }, [open]);

  const isValid =
    label.trim().length > 0 &&
    trigger.trim().length > 0 &&
    profiles.size > 0 &&
    section !== null;

  const handleSubmit = () => {
    if (!isValid || !section) return;
    onCreate(section, {
      id: uniqueIdFromLabel(label, existingIds),
      label: label.trim(),
      trigger: trigger.trim(),
      applicableProfiles: Array.from(profiles),
    });
    onOpenChange(false);
  };

  const toggleProfile = (profile: EmailProfile) => {
    setProfiles((prev) => {
      const next = new Set(prev);
      if (next.has(profile)) next.delete(profile);
      else next.add(profile);
      return next;
    });
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="max-w-[480px]" mobileClassName="px-4">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Criar cenário em {sectionLabel}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            O cenário entra no catálogo desta categoria. A mensagem fica editável depois pelo editor.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="scenario-label">Nome</Label>
            <Input
              id="scenario-label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Ex: Aviso de fatura customizada"
              autoFocus
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="scenario-trigger">Quando dispara</Label>
            <Textarea
              id="scenario-trigger"
              value={trigger}
              onChange={(e) => setTrigger(e.target.value)}
              placeholder="Descreva o evento que dispara este e-mail."
              rows={3}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Perfis aplicáveis</Label>
            <div className="flex flex-col gap-2">
              {ROLE_OPTIONS.map((r) => {
                const checked = profiles.has(r.id);
                return (
                  <label
                    key={r.id}
                    htmlFor={`scenario-profile-${r.id}`}
                    className="flex items-center gap-2 text-sm cursor-pointer"
                  >
                    <Checkbox
                      id={`scenario-profile-${r.id}`}
                      checked={checked}
                      onCheckedChange={() => toggleProfile(r.id)}
                    />
                    {r.label}
                  </label>
                );
              })}
            </div>
            {profiles.size === 0 && (
              <span className="text-xs text-destructive">Selecione pelo menos um perfil.</span>
            )}
          </div>
        </div>

        <ResponsiveDialogFooter>
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button disabled={!isValid} size="sm" onClick={handleSubmit}>
            Criar cenário
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
