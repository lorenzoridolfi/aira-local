import type { Member } from '../types';

export const isAdminRole = (role: Member['role']): boolean =>
  role === 'customer-admin' || role === 'mjv-admin';

/**
 * Retorna true se desativar este membro deixaria o escopo sem admin ativo.
 * - mjv-admin é singleton — sempre é o último (memory project_mjv_admin_singleton).
 * - customer-admin: bloqueia se for o único admin ATIVO do escopo.
 * - membros inativos ou não-admin retornam false (não há "último" a proteger).
 */
export const isLastActiveAdmin = (member: Member, all: Member[]): boolean => {
  if (!isAdminRole(member.role)) return false;
  if (member.status !== 'active') return false;
  if (member.role === 'mjv-admin') return true;
  const activeAdmins = all.filter(
    (m) => m.role === 'customer-admin' && m.status === 'active',
  );
  return activeAdmins.length <= 1 && activeAdmins[0]?.id === member.id;
};

/**
 * Usuário da MJV pelo e-mail: domínio começando em `mjv.` (ex.: `@mjv.com.br`).
 * É o critério da tela do cliente para separar a "Equipe MJV nesse cliente" da
 * lista de usuários do cliente — vale tanto para o consultor alocado quanto
 * para quem foi cadastrado direto no tenant com e-mail MJV. Exigir o ponto
 * evita pegar `@mjvx.com` por engano.
 */
export const isMjvEmail = (email: string | null | undefined): boolean =>
  /@mjv\./i.test((email ?? '').trim());
