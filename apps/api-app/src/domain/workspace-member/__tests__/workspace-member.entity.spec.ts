import { WorkspaceMember, WorkspaceMemberRole } from '../workspace-member.entity';
import { WorkspaceMemberInvalidRoleError } from '../../errors/workspace-member-errors';

function makeInput(overrides: Record<string, unknown> = {}) {
  return {
    id: 'member-001',
    tenantId: 'tenant-001',
    workspaceId: 'ws-001',
    userId: 'user-001',
    role: 'member',
    ...overrides,
  };
}

describe('WorkspaceMember Entity', () => {
  describe('create', () => {
    it('deve criar membro com role válida', () => {
      const member = WorkspaceMember.create(makeInput());

      expect(member.id).toBe('member-001');
      expect(member.tenantId).toBe('tenant-001');
      expect(member.workspaceId).toBe('ws-001');
      expect(member.userId).toBe('user-001');
      expect(member.role).toBe(WorkspaceMemberRole.MEMBER);
      expect(member.createdAt).toBeInstanceOf(Date);
    });

    it('deve aceitar role owner', () => {
      const member = WorkspaceMember.create(makeInput({ role: 'owner' }));
      expect(member.role).toBe(WorkspaceMemberRole.OWNER);
    });

    it('deve aceitar role admin', () => {
      const member = WorkspaceMember.create(makeInput({ role: 'admin' }));
      expect(member.role).toBe(WorkspaceMemberRole.ADMIN);
    });

    it('deve rejeitar role inválida', () => {
      expect(() => WorkspaceMember.create(makeInput({ role: 'superuser' })))
        .toThrow(WorkspaceMemberInvalidRoleError);
    });
  });

  describe('changeRole', () => {
    it('deve alterar role para valor válido', () => {
      const member = WorkspaceMember.create(makeInput({ role: 'member' }));

      member.changeRole('admin');

      expect(member.role).toBe(WorkspaceMemberRole.ADMIN);
    });

    it('deve rejeitar role inválida no changeRole', () => {
      const member = WorkspaceMember.create(makeInput());

      expect(() => member.changeRole('invalid')).toThrow(WorkspaceMemberInvalidRoleError);
    });
  });

  describe('reconstitute', () => {
    it('deve reconstituir membro a partir de props', () => {
      const now = new Date();
      const member = WorkspaceMember.reconstitute({
        id: 'member-002',
        tenantId: 'tenant-001',
        workspaceId: 'ws-001',
        userId: 'user-002',
        role: WorkspaceMemberRole.OWNER,
        createdAt: now,
      });

      expect(member.id).toBe('member-002');
      expect(member.role).toBe(WorkspaceMemberRole.OWNER);
    });
  });

  describe('toProps', () => {
    it('deve retornar snapshot imutável', () => {
      const member = WorkspaceMember.create(makeInput());
      const props = member.toProps();

      expect(props.id).toBe(member.id);
      expect(props.role).toBe(member.role);
      expect(props.workspaceId).toBe(member.workspaceId);
    });
  });
});
