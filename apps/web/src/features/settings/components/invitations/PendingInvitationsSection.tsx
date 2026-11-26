import { useState } from 'react';
import { Button } from '@aira/ui/components/button';
import { Skeleton } from '@aira/ui/components/skeleton';
import { TableList, TableListRow } from '@aira/ui/components/table-list';
import { formatarValidadeRestante } from '../../lib/invitation-expiry';
import type { PendingInvitation } from '../../types';

// Mesmo vocabulário da lista de usuários (`ROLE_LABEL` em MembersList): a
// pessoa vê "user" na linha do convite e "user" de novo quando ela vira membro.
const ROLE_LABEL: Record<string, string> = {
  'customer-admin': 'admin',
  'customer-member': 'user',
  'mjv-admin': 'admin MJV',
  'mjv-member': 'consultor MJV',
};

interface Props {
  invitations: PendingInvitation[];
  loading?: boolean;
  /** Rotaciona o token e reinicia a validade. O link anterior morre na hora. */
  onResend: (invitationId: string) => Promise<void> | void;
  onRevoke: (invitationId: string) => Promise<void> | void;
  /** `false` esconde as ações — perfis de leitura (ex.: `mjv-member`) veem a
   *  lista mas não agem sobre ela. */
  canManage: boolean;
}

/**
 * Convites pendentes de uma organização.
 *
 * ⚠️ **Agnóstico de fonte, e isso é o ponto.** Não chama hook nenhum: as duas
 * telas que o montam leem de rotas diferentes (a Visão geral do cliente por
 * `admin/organization/invitations`, o drill-in MJV por
 * `admin/customers/:id/invitations`) e passam os dados por prop. Acoplar um
 * hook aqui obrigaria a um `if` de tela dentro do componente — que é como
 * componente de lista vira componente de duas listas.
 *
 * Estado vazio é o `null`: sem convite pendente, a seção não existe. Uma caixa
 * dizendo "nenhum convite pendente" seria ruído permanente numa tela onde o
 * normal é não haver nenhum (CLA-US-04, AC 2).
 */
export function PendingInvitationsSection({
  invitations,
  loading = false,
  onResend,
  onRevoke,
  canManage,
}: Props) {
  // Por convite, e não global: reenviar um não pode travar o botão dos outros.
  const [emAndamento, setEmAndamento] = useState<string | null>(null);

  if (loading && invitations.length === 0) {
    return (
      <section className="flex flex-col gap-3" aria-busy="true" aria-label="Carregando convites pendentes">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-10 w-full" />
      </section>
    );
  }

  if (invitations.length === 0) return null;

  const executar = async (id: string, acao: (id: string) => Promise<void> | void) => {
    setEmAndamento(id);
    try {
      await acao(id);
    } finally {
      // A linha some quando a lista recarrega; limpar aqui cobre o caso de a
      // ação falhar e a linha continuar na tela.
      setEmAndamento(null);
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-medium text-foreground">Convites pendentes</h3>
        <span className="text-xs text-muted-foreground">
          {invitations.length === 1 ? '1 convite' : `${invitations.length} convites`}
        </span>
      </div>

      <div className="border border-border rounded-lg overflow-hidden">
        <TableList columnCount={canManage ? 4 : 3} expandable={false}>
          <thead>
            <tr className="border-b border-border bg-muted/30 text-xs">
              <th className="text-left font-medium text-muted-foreground px-3 py-2">E-mail</th>
              <th className="w-24 text-left font-medium text-muted-foreground px-3 py-2">Perfil</th>
              <th className="w-44 text-left font-medium text-muted-foreground px-3 py-2">Validade</th>
              {canManage && <th className="w-44 px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {invitations.map((inv) => {
              const ocupado = emAndamento === inv.id;
              return (
                <TableListRow key={inv.id} value={inv.id}>
                  <td className="px-3 py-2">
                    <span className="text-sm text-foreground">{inv.email}</span>
                    {inv.invitedBy && (
                      <span className="block text-xs text-muted-foreground">
                        convidado por {inv.invitedBy}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-sm text-muted-foreground">
                    {ROLE_LABEL[inv.role] ?? inv.role}
                  </td>
                  <td className="px-3 py-2 text-sm text-muted-foreground">
                    {formatarValidadeRestante(inv.expiresAt)}
                  </td>
                  {canManage && (
                    <td className="px-3 py-2">
                      <div className="flex justify-end gap-1">
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={ocupado}
                          onClick={() => {
                            void executar(inv.id, onResend);
                          }}
                        >
                          Reenviar
                        </Button>
                        {/* Nomeia o objeto: numa lista de vários convites,
                            "Revogar" sozinho não diz qual sai. */}
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={ocupado}
                          aria-label={`Revogar convite de ${inv.email}`}
                          onClick={() => {
                            void executar(inv.id, onRevoke);
                          }}
                        >
                          Revogar
                        </Button>
                      </div>
                    </td>
                  )}
                </TableListRow>
              );
            })}
          </tbody>
        </TableList>
      </div>
    </section>
  );
}
