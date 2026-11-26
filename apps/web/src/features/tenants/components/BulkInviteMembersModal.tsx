import { useState, useEffect, useMemo } from 'react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from '@/components/shared/responsive-modal';
import { Input } from '@aira/ui/components/input';
import { NativeSelect } from '@aira/ui/components/native-select';
import { Chip } from '@aira/ui/components/chip';
import { Button } from '@aira/ui/components/button';
import { Label } from '@aira/ui/components/label';
import { toast } from 'sonner';
import { ApiError } from '@/lib/api';
import { WelcomeEmailToggle } from './WelcomeEmailToggle';

/** Perfis que o convite de cliente pode conceder. `mjv-member` não entra: o
 *  convite de consultor MJV é derivado do domínio do e-mail, no backend. */
export type InviteRole = 'customer-member' | 'customer-admin';

export const DEFAULT_INVITE_ROLE: InviteRole = 'customer-member';

const ROLE_OPTIONS: readonly { value: InviteRole; label: string }[] = [
  { value: 'customer-member', label: 'User' },
  { value: 'customer-admin', label: 'Admin' },
];

export interface InviteEntry {
  email: string;
  /** Perfil que a pessoa terá ao aceitar. Default `customer-member`. */
  role: InviteRole;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Total de assentos do tenant (vem de tenant.seats_limit). */
  seatsLimit: number;
  /** Quantos já estão usados (member_count). */
  seatsUsed: number;
  /** Quando true, esconde o contador "X de Y assentos disponíveis" e ignora
   *  o cap (usado em pseudo-tenants tipo MJV interno onde seats pago não se aplica). */
  hideSeatsCap?: boolean;
  /** Submit batch — recebe pares (email, role). O NOME não é coletado aqui:
   *  quem o informa é a própria pessoa convidada, na tela de aceite (D7). */
  onInvite: (invites: InviteEntry[]) => Promise<void> | void;
  /** Estado atual do toggle de envio automático. Se omitido, o toggle não renderiza. */
  welcomeEmailEnabled?: boolean;
  /** Callback de mudança do toggle. Compartilhado com o toggle no /settings?tenantId=tenant
   *  via fonte única (`tenant.welcome_email_auto`). */
  onWelcomeEmailChange?: (next: boolean) => Promise<unknown> | unknown;
}

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;
const isValidEmail = (s: string) => EMAIL_RE.test(s);
const PASTE_SPLIT = /[\s,;]+/;
// Limite de caracteres exibido no chip — emails maiores ganham reticências.
// Email completo continua acessível via `title` (tooltip nativo).
const EMAIL_DISPLAY_MAX = 16;

function truncateEmail(email: string): string {
  return email.length > EMAIL_DISPLAY_MAX
    ? `${email.slice(0, EMAIL_DISPLAY_MAX)}…`
    : email;
}

export function BulkInviteMembersModal({
  open,
  onOpenChange,
  seatsLimit,
  seatsUsed,
  hideSeatsCap = false,
  onInvite,
  welcomeEmailEnabled,
  onWelcomeEmailChange,
}: Props) {
  const [invites, setInvites] = useState<InviteEntry[]>([]);
  const [draft, setDraft] = useState('');
  const [draftInvalid, setDraftInvalid] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setInvites([]);
      setDraft('');
      setDraftInvalid(false);
      setSubmitting(false);
    }
  }, [open]);

  // hideSeatsCap=true → tenant sem cap (MJV interno). Trata como ilimitado.
  const seatsAvailable = hideSeatsCap
    ? Infinity
    : Math.max(0, seatsLimit - seatsUsed);

  // Email digitado mas ainda não "commitado" como chip (sem Enter/vírgula).
  // Contamos um draft válido pra habilitar o submit — senão o botão fica
  // desabilitado mesmo com um email digitado, o que confunde o usuário.
  const draftTrimmed = draft.trim();
  const hasPendingValidDraft =
    draftTrimmed !== '' &&
    isValidEmail(draftTrimmed) &&
    !invites.some((i) => i.email.toLowerCase() === draftTrimmed.toLowerCase());

  const committedCount = invites.length;
  const validCount = committedCount + (hasPendingValidDraft ? 1 : 0);
  const exceedsCap = !hideSeatsCap && validCount > seatsAvailable;
  const canSubmit = validCount > 0 && !exceedsCap && !submitting;

  const addEmails = (raws: string[]) => {
    const cleaned = raws.map((r) => r.trim()).filter(Boolean);
    if (cleaned.length === 0) return { added: 0, invalid: 0 };
    setInvites((prev) => {
      const existing = new Set(prev.map((i) => i.email.toLowerCase()));
      const next = [...prev];
      let invalid = 0;
      for (const email of cleaned) {
        const lower = email.toLowerCase();
        if (existing.has(lower)) continue;
        if (!isValidEmail(email)) {
          invalid += 1;
          continue;
        }
        if (next.length >= seatsAvailable) break;
        existing.add(lower);
        next.push({ email, role: DEFAULT_INVITE_ROLE });
      }
      return next;
    });
    return { added: cleaned.length, invalid: cleaned.filter((e) => !isValidEmail(e)).length };
  };

  /** Commita o draft atual. Retorna true se commitou um email válido. */
  const commitDraft = (): boolean => {
    const v = draft.trim();
    if (!v) return false;
    if (!isValidEmail(v)) {
      setDraftInvalid(true);
      return false;
    }
    addEmails([v]);
    setDraft('');
    setDraftInvalid(false);
    return true;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft();
    } else if (e.key === 'Backspace' && draft === '' && invites.length > 0) {
      // Remove o último ao apagar com input vazio (paridade com TagInput).
      setInvites((prev) => prev.slice(0, -1));
    }
  };

  /** Vírgula no draft = commit. Quando digitar `a@b.com,` o input quebra
   *  no separador: parte antes vira chip, parte depois vira novo draft. */
  const handleChange = (raw: string) => {
    if (!raw.includes(',')) {
      setDraft(raw);
      if (draftInvalid) setDraftInvalid(false);
      return;
    }
    const parts = raw.split(',');
    const tail = parts.pop() ?? '';
    const heads = parts.map((p) => p.trim()).filter(Boolean);
    if (heads.length > 0) {
      const invalid = heads.filter((h) => !isValidEmail(h));
      const valid = heads.filter((h) => isValidEmail(h));
      if (valid.length > 0) addEmails(valid);
      setDraftInvalid(invalid.length > 0);
    } else if (draftInvalid) {
      setDraftInvalid(false);
    }
    setDraft(tail);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData('text');
    if (!text || !PASTE_SPLIT.test(text)) return;
    e.preventDefault();
    addEmails(text.split(PASTE_SPLIT));
    setDraft('');
    setDraftInvalid(false);
  };

  const updateRole = (index: number, role: InviteRole) => {
    setInvites((prev) => prev.map((inv, i) => (i === index ? { ...inv, role } : inv)));
  };

  const removeInvite = (index: number) => {
    setInvites((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    // Inclui um draft válido ainda não commitado no payload final, pra que
    // convidar com um único email digitado funcione sem exigir Enter/vírgula.
    const finalInvites: InviteEntry[] = hasPendingValidDraft
      ? [...invites, { email: draftTrimmed, role: DEFAULT_INVITE_ROLE }]
      : invites;
    setSubmitting(true);
    try {
      const payload = finalInvites.map((inv) => ({ email: inv.email, role: inv.role }));
      await onInvite(payload);
      toast.success(
        `${finalInvites.length} convite${finalInvites.length === 1 ? '' : 's'} enviado${finalInvites.length === 1 ? '' : 's'}`,
      );
      onOpenChange(false);
    } catch (err) {
      if (!(err instanceof ApiError)) {
        toast.error('Não foi possível enviar os convites');
      }
      // ApiError: mensagens individuais já exibidas pelo hook — modal permanece aberto.
    } finally {
      setSubmitting(false);
    }
  };

  // Baseado em emails já commitados (não no draft em digitação), pra não
  // travar o input enquanto o usuário ainda está digitando o último email.
  const atMax = useMemo(() => committedCount >= seatsAvailable, [committedCount, seatsAvailable]);

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="sm:max-w-[480px] max-h-[90vh] overflow-y-auto">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Enviar convites</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 px-4 pb-4 sm:px-0 sm:pb-0">
          {/* Entrada de email — single input. Enter commit, paste com
              separadores cria vários convites. Cada email vira uma linha
              abaixo com chip + campo "Nome". */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <Label htmlFor="bulk-email-input">Email</Label>
              {hideSeatsCap ? (
                validCount > 0 && (
                  <span className="text-[10px] text-muted-foreground">
                    {validCount} {validCount === 1 ? 'convite' : 'convites'}
                  </span>
                )
              ) : (
                <span className={`text-[10px] ${exceedsCap ? 'text-destructive' : 'text-muted-foreground'}`}>
                  {validCount} de {seatsAvailable} assentos disponíveis
                </span>
              )}
            </div>
            <Input
              id="bulk-email-input"
              type="email"
              value={draft}
              disabled={atMax}
              onChange={(e) => handleChange(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                atMax
                  ? 'Limite de assentos atingido'
                  : 'Adicione emails separados por vírgula'
              }
              aria-invalid={draftInvalid}
              aria-label="Email do convidado"
            />
            {draftInvalid && (
              <span className="text-[10px] text-destructive">Email inválido.</span>
            )}
            {exceedsCap && (
              <span className="text-[10px] text-destructive">
                Excede o limite de assentos. Aumente assentos em "Editar dados" ou remova convites.
              </span>
            )}
          </div>

          {/* Linha por convite: [chip removível] [perfil] — adicionada em ordem
              cronológica de inclusão. O campo de nome saiu daqui (D7): quem
              escolhe o próprio nome é a pessoa convidada, na tela de aceite.
              Pedir a quem convida que invente o nome de outra pessoa produzia
              "joao" vindo de `joao@cliente.com` em metade dos cadastros. */}
          {invites.length > 0 && (
            <div className="flex flex-col gap-2">
              {invites.map((inv, i) => (
                <div key={`${inv.email}-${i}`} className="flex items-center gap-2">
                  <Chip
                    size="sm"
                    variant="outline"
                    action="remove"
                    onAction={() => removeInvite(i)}
                    actionLabel={`Remover ${inv.email}`}
                  >
                    {/* Trunca em 16 chars; email completo fica no title pra
                        hover/sr e na actionLabel do botão de remover. */}
                    <span title={inv.email}>{truncateEmail(inv.email)}</span>
                  </Chip>
                  <NativeSelect
                    value={inv.role}
                    onChange={(e) => updateRole(i, e.target.value as InviteRole)}
                    aria-label={`Perfil de ${inv.email}`}
                    className="h-8 flex-1 min-w-0"
                  >
                    {ROLE_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              ))}
            </div>
          )}

          {welcomeEmailEnabled !== undefined && onWelcomeEmailChange && (
            <WelcomeEmailToggle
              enabled={welcomeEmailEnabled}
              onChange={onWelcomeEmailChange}
            />
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {submitting ? 'Enviando...' : `Convidar ${validCount || ''}`.trim()}
            </Button>
          </div>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
