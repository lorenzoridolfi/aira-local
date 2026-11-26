import { Braces, ChevronDown, Crown, Globe, User as UserIcon, UserCheck } from 'lucide-react';
import { Button } from '@aira/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@aira/ui/components/dropdown-menu';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@aira/ui/components/popover';
import { Tabs, TabsList, TabsTrigger } from '@aira/ui/components/tabs';
import type { InviteProfile } from '@/types/invite-template';
import {
  EmailVariablesPanel,
  SYSTEM_CONTEXT_VARS,
  SYSTEM_GLOBAL_VARS,
  TEMPLATE_ACCEPT_INVITE_VARS,
  TEMPLATE_INVITE_VARS,
  type VarGroup,
} from './email-sends/EmailVariablesPanel';
import {
  LOCALE_LABEL,
  LOCALES,
  type EmailLocale,
  type EmailProfile,
} from '../types/email-template';
import type { EmailSectionId } from '../lib/email-scenarios';

interface EmailSendsSubnavProps {
  activeSection: EmailSectionId;
  /** Role do convite (template section). */
  inviteProfile: InviteProfile;
  /** Role canônico para cenários transacionais (system sections). */
  emailRole: EmailProfile;
  emailLocale: EmailLocale;
  onSectionChange: (section: EmailSectionId) => void;
  onInviteProfileChange: (role: InviteProfile) => void;
  onEmailRoleChange: (role: EmailProfile) => void;
  onLocaleChange: (locale: EmailLocale) => void;
}

// Template de convite hoje só cobre lado cliente (decisão MVP — convite MJV é
// futuro). Os 2 tabs aqui correspondem a customer-admin e customer-member,
// mas o storage interno do InviteTemplate ainda usa 'admin'/'user'.
const INVITE_ROLE_OPTIONS: readonly { id: InviteProfile; label: string; icon: typeof Crown }[] = [
  { id: 'admin', label: 'Admin do cliente', icon: Crown },
  { id: 'user', label: 'Membro do cliente', icon: UserIcon },
];

// Perfis canônicos pros cenários transacionais (decisão C6 do design doc).
// mjv-admin fica de fora: é singleton, provisionado internamente, sem
// fluxo de e-mail aplicável.
const EMAIL_ROLE_OPTIONS: readonly { id: EmailProfile; label: string; icon: typeof Crown }[] = [
  { id: 'customer-admin', label: 'Admin do cliente', icon: Crown },
  { id: 'customer-member', label: 'Membro do cliente', icon: UserIcon },
  { id: 'mjv-member', label: 'Membro MJV', icon: UserCheck },
];

/**
 * Subnav de "Envios de e-mail" — duas linhas:
 *   1. Parent tabs (Template / Sistema) — line variant.
 *   2. Role tabs (esquerda) + Variáveis e locale (direita).
 *
 * Variáveis no popover são filtradas por seção: Template usa só os 3
 * globais do convite; Sistema lista globals + por contexto.
 *
 * Role tabs variam por seção: Template tem 2 (admin/user do cliente);
 * Sistema tem 4 (4 perfis canônicos do app_role).
 */
export function EmailSendsSubnav({
  activeSection,
  inviteProfile,
  emailRole,
  emailLocale,
  onSectionChange,
  onInviteProfileChange,
  onEmailRoleChange,
  onLocaleChange,
}: EmailSendsSubnavProps) {
  const isTemplateTab = activeSection === 'template';
  const topLevelTab: 'template' | 'system' = isTemplateTab ? 'template' : 'system';

  const handleTopLevelChange = (value: string) => {
    if (value === 'template') {
      onSectionChange('template');
    } else {
      onSectionChange('notifications');
    }
  };

  const variableGroups: readonly VarGroup[] = isTemplateTab
    ? [
        { vars: TEMPLATE_INVITE_VARS },
        // Grupo rotulado à parte: estas só existem no convite por link de
        // aceite. Misturá-las com as de cima faria os outros templates da
        // mesma seção exibirem variáveis que não interpolam.
        { label: 'Convite por link de aceite', vars: TEMPLATE_ACCEPT_INVITE_VARS },
      ]
    : [
        { label: 'Variáveis globais', vars: SYSTEM_GLOBAL_VARS },
        { label: 'Por contexto', vars: SYSTEM_CONTEXT_VARS },
      ];

  return (
    <div className="mb-12 md:-mt-4 flex flex-col gap-4">
      <Tabs value={topLevelTab} onValueChange={handleTopLevelChange}>
        <TabsList variant="underline" size="sm" overflow="scroll">
          <TabsTrigger value="template">Template de convite</TabsTrigger>
          <TabsTrigger value="system">E-mails de sistema</TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="flex flex-wrap items-center justify-between gap-2">
        {isTemplateTab ? (
          <Tabs value={inviteProfile} onValueChange={(v) => onInviteProfileChange(v as InviteProfile)}>
            <TabsList variant="ghost" size="xs">
              {INVITE_ROLE_OPTIONS.map((r) => (
                <TabsTrigger key={r.id} value={r.id}>
                  <r.icon />
                  {r.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        ) : (
          <Tabs value={emailRole} onValueChange={(v) => onEmailRoleChange(v as EmailProfile)}>
            <TabsList variant="ghost" size="xs" overflow="scroll">
              {EMAIL_ROLE_OPTIONS.map((r) => (
                <TabsTrigger key={r.id} value={r.id}>
                  <r.icon />
                  {r.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        )}

        <div className="flex items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="xs" className="gap-1.5">
                <Braces />
                Variáveis
                <ChevronDown className="size-3 opacity-60" />
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="end"
              className="w-[360px]"
              onOpenAutoFocus={(e) => e.preventDefault()}
            >
              <EmailVariablesPanel groups={variableGroups} />
            </PopoverContent>
          </Popover>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="xs" className="gap-1.5">
                <Globe />
                {LOCALE_LABEL[emailLocale]}
                <ChevronDown className="size-3 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" size="xs">
              {LOCALES.map((l) => (
                <DropdownMenuItem
                  key={l}
                  onClick={() => onLocaleChange(l)}
                  className={emailLocale === l ? 'text-accent-foreground font-medium' : ''}
                >
                  {LOCALE_LABEL[l]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </div>
  );
}
