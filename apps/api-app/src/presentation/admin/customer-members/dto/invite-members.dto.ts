import { z } from 'zod';

export const InviteMembersSchema = z.object({
  members: z.array(
    z.object({
      /**
       * Opcional desde que o convite virou link de aceite (D7): quem escolhe o
       * próprio nome é a pessoa convidada, na tela de aceite. Exigi-lo aqui
       * obrigaria quem convida a inventar o nome de outra pessoa.
       *
       * O ramo MJV ainda precisa de um nome para o e-mail do consultor; o
       * fallback vive em `invite-customer-members.usecase.ts:118-121`. Por isso
       * string vazia NÃO é erro — ela vira `undefined` aqui e o fallback
       * resolve, em vez de devolver 400 para um campo que o modal pode mandar
       * em branco legitimamente.
       */
      name: z
        .string()
        .trim()
        .optional()
        .transform((v) => (v ? v : undefined)),
      /**
       * ⚠️ `.trim()` ANTES do `.email()`, e isso não é cosmético: `Invitation.create()`
       * — como `CustomerMember.create()` — **reprova** e-mail com espaço nas bordas em
       * vez de aparar, porque a validação roda antes da normalização nas duas
       * entidades, de propósito. Sem o trim aqui, colar " ana@cliente.com " no modal
       * (o que um copiar-colar de planilha produz o tempo todo) viraria "e-mail
       * inválido". Aparar é responsabilidade da borda; a entidade só aceita o que já
       * está limpo.
       */
      email: z.string().trim().email('E-mail inválido'),
      role: z.enum(['customer-admin', 'customer-member', 'mjv-member']).optional(),
    }),
  ).min(1, 'Informe ao menos um membro'),
});

export type InviteMembersDto = z.infer<typeof InviteMembersSchema>;
