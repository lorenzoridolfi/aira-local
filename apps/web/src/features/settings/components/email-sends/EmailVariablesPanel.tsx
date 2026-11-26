import { useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@aira/ui/components/tooltip';

export interface VarDef {
  key: string;
  description: string;
}

export interface VarGroup {
  /** Label opcional do grupo. Quando ausente, renderiza só os chips. */
  label?: string;
  vars: readonly VarDef[];
}

interface EmailVariablesPanelProps {
  groups: readonly VarGroup[];
}

/**
 * Painel de variáveis disponíveis pra usar no template do cenário.
 * Click copia `{{key}}` pro clipboard. Backend interpola na hora do envio.
 *
 * Feedback inline (sem toast): o ícone do chip alterna de Copy → Check
 * por ~1.5s e o tooltip troca pra "Copiado". Padrão espelha o usado em
 * TemplateEditor da tab "Template de convite".
 */
export function EmailVariablesPanel({ groups }: EmailVariablesPanelProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleCopy = async (key: string) => {
    const text = `{{${key}}}`;
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    }
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    setCopiedKey(key);
    copyTimerRef.current = setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <div className="flex flex-col gap-3">
      {groups.map((g, i) => (
        <Group
          key={g.label ?? `group-${i}`}
          group={g}
          copiedKey={copiedKey}
          onCopy={handleCopy}
        />
      ))}
    </div>
  );
}

interface GroupProps {
  group: VarGroup;
  copiedKey: string | null;
  onCopy: (key: string) => void;
}

function Group({ group, copiedKey, onCopy }: GroupProps) {
  return (
    <div className="flex flex-col gap-1.5">
      {group.label && (
        <span className="text-[10px] text-muted-foreground/80">{group.label}</span>
      )}
      <div className="flex flex-wrap gap-1.5">
        {group.vars.map((v) => {
          const copied = copiedKey === v.key;
          return (
            <Tooltip key={v.key}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onCopy(v.key)}
                  className="inline-flex items-center gap-1 rounded-md bg-accent/10 px-2 py-1 text-[10px] font-mono text-secondary-foreground hover:bg-accent/20 hover:text-foreground transition-colors"
                >
                  {`{{${v.key}}}`}
                  {copied ? (
                    <Check className="size-3 text-accent-foreground" />
                  ) : (
                    <Copy className="size-3 text-muted-foreground" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent side="top" className="text-xs">
                {copied ? 'Copiado' : v.description}
              </TooltipContent>
            </Tooltip>
          );
        })}
      </div>
    </div>
  );
}

// Catálogos pré-definidos pros consumers — exportados pra ficar
// declarado num só lugar (SettingsView consome pra alimentar o popover).

export const TEMPLATE_INVITE_VARS: readonly VarDef[] = [
  { key: 'nome_admin', description: 'Nome do primeiro admin do tenant' },
  { key: 'nome_destinatario', description: 'Nome do destinatário do email (admin ou user)' },
  { key: 'nome_cliente', description: 'Nome do tenant criado' },
];

/**
 * Variáveis do cenário `onboarding.invite.accept` — o convite por link de aceite.
 *
 * Grupo próprio, e não somadas a `TEMPLATE_INVITE_VARS`, porque o painel é por
 * seção e não por cenário: jogar tudo na mesma lista faria os outros templates
 * de convite exibirem variáveis que eles não interpolam, que é o mesmo defeito
 * ao contrário.
 *
 * ⚠️ `nome_destinatario` **não** existe aqui: quando o convite sai, ninguém
 * sabe o nome de quem foi convidado — é ele quem o informa, na tela de aceite
 * (D7). Por isso o corpo padrão abre com "Olá," sem nome.
 *
 * `nome_cliente` vale nos dois grupos e por isso fica só no de cima.
 *
 * Espelha `api-app/src/application/email-template/scenario-defaults.ts`. Se um
 * lado ganhar variável, o outro precisa ganhar também — aqui a consequência de
 * divergir é o admin colar no template uma chave que nunca é substituída, e o
 * `{{...}}` cru chega no e-mail do convidado.
 */
export const TEMPLATE_ACCEPT_INVITE_VARS: readonly VarDef[] = [
  { key: 'link_aceite', description: 'URL de uso único para criar a senha e ativar o acesso' },
  { key: 'validade_dias', description: 'Dias de validade do link (7)' },
  { key: 'nome_quem_convidou', description: 'Nome de quem enviou o convite' },
];

export const SYSTEM_GLOBAL_VARS: readonly VarDef[] = [
  { key: 'nome_destinatario', description: 'Nome de quem recebe o e-mail' },
  { key: 'nome_admin', description: 'Nome do admin do tenant (quem convidou ou referência)' },
  { key: 'nome_cliente', description: 'Nome comercial do tenant' },
  { key: 'link_acesso', description: 'URL principal do CTA' },
  { key: 'senha_temp', description: 'Senha temporária (apenas em fluxos não-SSO)' },
];

export const SYSTEM_CONTEXT_VARS: readonly VarDef[] = [
  { key: 'valor', description: 'Valor monetário (billing)' },
  { key: 'moeda', description: 'Código da moeda (BRL, USD, EUR)' },
  { key: 'vencimento', description: 'Data de vencimento de fatura' },
  { key: 'plano', description: 'Nome do plano contratado' },
  { key: 'dias_restantes', description: 'Dias até expirar (trial, cartão)' },
  { key: 'data_expiracao', description: 'Data de expiração (link, trial, senha temp)' },
  { key: 'ultimos_4_cartao', description: 'Últimos 4 dígitos do cartão' },
  { key: 'recurso', description: 'Recurso atingido em limite' },
  { key: 'usado', description: 'Quantidade utilizada' },
  { key: 'limite', description: 'Limite do recurso' },
  { key: 'nome_dispositivo', description: 'Device de login suspeito' },
  { key: 'localizacao', description: 'Localização do login suspeito' },
  { key: 'ip', description: 'IP do login suspeito' },
  { key: 'horario_acesso', description: 'Horário do acesso (login, mudança de senha)' },
];
