// Convite mapeado aos 4 roles canônicos (customer-admin, customer-member, mjv-admin, mjv-member).
// Para MVP atual, edição cobre admin e user (proxy de customer-admin/customer-member);
// variantes MJV são geradas a partir dos defaults até o backend distinguir o destinatário.
// Ver D:\Git\.tasks\roles-padronizacao-aira.md §1.2.
export type InviteProfile = 'admin' | 'user';

export interface InviteTemplate {
  greeting_admin: string;
  greeting_user: string;
  title_admin: string;
  title_user: string;
  body_admin: string;
  body_user: string;
  cta_label_admin: string;
  cta_label_user: string;
}

export type TemplateVariable = {
  key: string;
  description: string;
};
