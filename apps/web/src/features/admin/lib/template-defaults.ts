import type { InviteTemplate, TemplateVariable } from '@/types/invite-template';

// Convite cobre só lado cliente (customer-admin/customer-member). Variantes
// pra mjv-admin/mjv-member ficam pra próxima iteração — ver
// D:\Git\.tasks\roles-padronizacao-aira.md §2.4.
export const DEFAULT_TEMPLATE: InviteTemplate = {
  greeting_admin: 'Olá, {{nome_admin}}',
  greeting_user: 'Olá, {{nome_destinatario}}',

  title_admin: 'Seu acesso está liberado',
  title_user: 'Boas-vindas à Flint',

  body_admin: `Você foi habilitado(a) como admin da {{nome_cliente}} na Flint — a plataforma de personas sintéticas e pesquisa qualitativa da MJV. A partir de agora você pode configurar pilares, convidar o time e ativar o radar de tendências em poucos minutos.

Use a senha temporária abaixo no primeiro acesso. Você poderá alterá-la em seguida.`,

  body_user: `Você foi convidado(a) a acessar o espaço da {{nome_cliente}} na Flint — a plataforma de personas sintéticas e pesquisa qualitativa da MJV. Aqui o time conduz pesquisas, gera insights e dialoga com personas em fluxo contínuo.

Use a senha temporária abaixo no primeiro acesso. Para dúvidas sobre permissões ou pilares, fale com {{nome_admin}}.`,

  cta_label_admin: 'Entrar na Flint',
  cta_label_user: 'Entrar na Flint',
};

export const SAMPLE_DATA: Record<string, string> = {
  nome_admin: 'Bruno Lima',
  nome_destinatario: 'Carolina Sonda',
  nome_cliente: 'Itaú',
  link_acesso: 'https://aira.mjv.com.br/setup/abc123',
  senha_temp: 'Flint-9fn7kv-2026',
};

// `link_acesso` e `senha_temp` ficam fora da lista: são slots fixos do
// TemplatePreview (CTA + ticket dashed) e não devem ser inseridos em texto
// editável — quem manipula são as áreas estáticas do email.
export const TEMPLATE_VARIABLES: TemplateVariable[] = [
  { key: 'nome_admin', description: 'Nome do primeiro admin do tenant' },
  { key: 'nome_destinatario', description: 'Nome do destinatário do email (admin ou user)' },
  { key: 'nome_cliente', description: 'Nome do tenant criado' },
];

export function renderWithSample(text: string): string {
  return text.replaceAll(/\{\{(\w+)\}\}/g, (_match, key: string) => SAMPLE_DATA[key] ?? `{{${key}}}`);
}
