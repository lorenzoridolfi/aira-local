import { MjvAssignment } from '../mjv-assignment.entity';
import type { FeatureFlag } from '../../shared/feature-flag.types';

describe('MjvAssignment Entity', () => {
  describe('create', () => {
    it('deve gerar id único a cada chamada', () => {
      const a = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });
      const b = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });

      expect(a.id).toBeTruthy();
      expect(b.id).toBeTruthy();
      expect(a.id).not.toBe(b.id);
    });

    it('deve definir assignedAt como instância de Date', () => {
      const assignment = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });
      expect(assignment.assignedAt).toBeInstanceOf(Date);
    });

    it('deve preservar mjvUserId e customerId informados', () => {
      const assignment = MjvAssignment.create({ mjvUserId: 'mjv-42', customerId: 'cust-99' });
      expect(assignment.mjvUserId).toBe('mjv-42');
      expect(assignment.customerId).toBe('cust-99');
    });
  });

  describe('reconstitute', () => {
    it('deve preservar todos os props originais', () => {
      const now = new Date('2024-01-15T10:00:00Z');
      const props = {
        id: 'assign-001',
        mjvUserId: 'mjv-1',
        customerId: 'cust-1',
        assignedAt: now,
        featureFlags: null,
      };

      const assignment = MjvAssignment.reconstitute(props);

      expect(assignment.id).toBe('assign-001');
      expect(assignment.mjvUserId).toBe('mjv-1');
      expect(assignment.customerId).toBe('cust-1');
      expect(assignment.assignedAt).toBe(now);
    });

    it('deve restaurar featureFlags quando presentes', () => {
      const flags: FeatureFlag[] = [{ name: 'feat-x', enable: true }];
      const props = {
        id: 'assign-002',
        mjvUserId: 'mjv-2',
        customerId: 'cust-2',
        assignedAt: new Date(),
        featureFlags: flags,
      };

      const assignment = MjvAssignment.reconstitute(props);

      expect(assignment.featureFlags).toEqual(flags);
    });
  });

  describe('toProps', () => {
    it('deve retornar cópia dos props', () => {
      const now = new Date('2024-01-15T10:00:00Z');
      const props = {
        id: 'assign-001',
        mjvUserId: 'mjv-1',
        customerId: 'cust-1',
        assignedAt: now,
        featureFlags: null,
      };

      const assignment = MjvAssignment.reconstitute(props);
      const result = assignment.toProps();

      expect(result).toEqual(props);
      expect(result).not.toBe(props);
    });
  });

  describe('updateFeatureFlags', () => {
    it('create() deve inicializar featureFlags como null', () => {
      const assignment = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });
      expect(assignment.featureFlags).toBeNull();
    });

    it('updateFeatureFlags() deve setar as flags informadas', () => {
      const assignment = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });
      const flags: FeatureFlag[] = [
        { name: 'feat-a', enable: true },
        { name: 'feat-b', enable: false },
      ];

      assignment.updateFeatureFlags(flags);

      expect(assignment.featureFlags).toEqual(flags);
    });

    it('toProps() deve incluir featureFlags após updateFeatureFlags()', () => {
      const assignment = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });
      const flags: FeatureFlag[] = [{ name: 'feat-c', enable: true }];

      assignment.updateFeatureFlags(flags);
      const result = assignment.toProps();

      expect(result.featureFlags).toEqual(flags);
    });
  });

  describe('setFeatureFlag', () => {
    it('a partir de featureFlags null cria só a entrada informada', () => {
      const assignment = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });
      expect(assignment.featureFlags).toBeNull();

      assignment.setFeatureFlag('Personas', false);

      expect(assignment.featureFlags).toEqual([{ name: 'Personas', enable: false }]);
    });

    it('faz upsert preservando as demais flags', () => {
      const assignment = MjvAssignment.create({ mjvUserId: 'mjv-1', customerId: 'cust-1' });
      assignment.updateFeatureFlags([
        { name: 'Personas', enable: true },
        { name: 'Pesquisa Quali', enable: true },
      ]);

      assignment.setFeatureFlag('Personas', false);

      expect(assignment.featureFlags).toEqual([
        { name: 'Personas', enable: false },
        { name: 'Pesquisa Quali', enable: true },
      ]);
    });
  });
});
