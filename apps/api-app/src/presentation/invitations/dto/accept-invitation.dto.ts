import { z } from 'zod';

export const AcceptInvitationSchema = z.object({
  /** D7 — o nome é escolhido pela própria pessoa, aqui, e não por quem convidou. */
  name: z.string().trim().min(1, 'Nome obrigatório'),
  /**
   * ⚠️ Sem `.trim()`: aparar uma senha muda silenciosamente o segredo, e a
   * pessoa que digitou um espaço final nunca mais entraria.
   *
   * ⚠️ E **sem regra de força aqui**. A política (≥8 caracteres, 1 maiúscula, 1
   * número) vive em `domain/shared/password-policy` e é aplicada pelo use case,
   * que responde 422 `WEAK_PASSWORD` com a mensagem da política. Duplicá-la
   * neste schema criaria duas fontes de verdade e faria a mesma senha fraca
   * responder 400 ou 422 conforme a ordem dos validadores.
   *
   * O `max` não é política, é sanidade: impede pagar argon2 sobre um corpo de
   * megabytes. Fica bem acima de qualquer senha real, inclusive frase-senha.
   */
  password: z.string().min(1, 'Senha obrigatória').max(1024, 'Senha longa demais'),
});

export type AcceptInvitationDto = z.infer<typeof AcceptInvitationSchema>;

/** O que a tela de aceite mostra antes do formulário. Nada além disto. */
export interface InvitationPreviewDto {
  email: string;
  organizationName: string;
  role: string;
}
