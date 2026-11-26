import { Workspace } from '../workspace.entity';
import { WorkspaceValidationError } from '../../errors/workspace-errors';

function makeInput(overrides: Partial<{ id: string; tenantId: string; name: string }> = {}) {
  return {
    id: 'ws-001',
    tenantId: 'tenant-001',
    name: 'Meu Workspace',
    ...overrides,
  };
}

describe('Workspace Entity', () => {
  describe('create', () => {
    it('deve criar workspace com dados válidos', () => {
      const ws = Workspace.create(makeInput());

      expect(ws.id).toBe('ws-001');
      expect(ws.tenantId).toBe('tenant-001');
      expect(ws.name).toBe('Meu Workspace');
      expect(ws.createdAt).toBeInstanceOf(Date);
      expect(ws.updatedAt).toBeInstanceOf(Date);
    });

    it('deve fazer trim do nome', () => {
      const ws = Workspace.create(makeInput({ name: '  Espaços  ' }));
      expect(ws.name).toBe('Espaços');
    });

    it('deve rejeitar nome vazio', () => {
      expect(() => Workspace.create(makeInput({ name: '' })))
        .toThrow(WorkspaceValidationError);
    });

    it('deve rejeitar nome com apenas espaços', () => {
      expect(() => Workspace.create(makeInput({ name: '   ' })))
        .toThrow(WorkspaceValidationError);
    });

    it('deve rejeitar nome com mais de 120 caracteres', () => {
      const longName = 'a'.repeat(121);
      expect(() => Workspace.create(makeInput({ name: longName })))
        .toThrow(WorkspaceValidationError);
    });

    it('deve aceitar nome com exatamente 120 caracteres', () => {
      const name = 'a'.repeat(120);
      const ws = Workspace.create(makeInput({ name }));
      expect(ws.name).toBe(name);
    });
  });

  describe('rename', () => {
    it('deve renomear com nome válido', () => {
      const ws = Workspace.create(makeInput());
      const updatedAtBefore = ws.updatedAt;

      ws.rename('Novo Nome');

      expect(ws.name).toBe('Novo Nome');
      expect(ws.updatedAt.getTime()).toBeGreaterThanOrEqual(updatedAtBefore.getTime());
    });

    it('deve rejeitar rename com nome vazio', () => {
      const ws = Workspace.create(makeInput());
      expect(() => ws.rename('')).toThrow(WorkspaceValidationError);
    });

    it('deve rejeitar rename com nome maior que 120 caracteres', () => {
      const ws = Workspace.create(makeInput());
      expect(() => ws.rename('x'.repeat(121))).toThrow(WorkspaceValidationError);
    });
  });

  describe('reconstitute', () => {
    it('deve reconstituir workspace a partir de props', () => {
      const now = new Date();
      const ws = Workspace.reconstitute({
        id: 'ws-002',
        tenantId: 'tenant-002',
        name: 'Reconstituído',
        icon: null,
        color: null,
        context: null,
        createdAt: now,
        updatedAt: now,
      });

      expect(ws.id).toBe('ws-002');
      expect(ws.name).toBe('Reconstituído');
    });
  });

  describe('toProps', () => {
    it('deve retornar snapshot imutável das props', () => {
      const ws = Workspace.create(makeInput());
      const props = ws.toProps();

      expect(props.id).toBe(ws.id);
      expect(props.name).toBe(ws.name);
      expect(props.tenantId).toBe(ws.tenantId);
    });
  });
});
