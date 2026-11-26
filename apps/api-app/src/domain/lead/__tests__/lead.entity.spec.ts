import { describe, expect, it } from 'vitest';
import { Lead, type CreateLeadProps, type LeadProps } from '../lead.entity';
import {
  LeadNameRequiredError,
  LeadInvalidEmailError,
  LeadSessionRequiredError,
} from '../lead.errors';

function makeInput(overrides: Partial<CreateLeadProps> = {}): CreateLeadProps {
  return {
    tenantId: '11111111-1111-1111-1111-111111111111',
    name: 'Ana Souza',
    email: 'ana@exemplo.com.br',
    sessionId: 'fc2f76f7-be12-4489-85b8-f77eaec1c6df',
    ...overrides,
  };
}

describe('Lead', () => {
  describe('create', () => {
    it('rejeita nome vazio', () => {
      expect(() => Lead.create(makeInput({ name: '   ' }))).toThrow(LeadNameRequiredError);
    });

    it('rejeita email inválido', () => {
      for (const email of ['ana', 'ana@', '@exemplo.com', 'ana@exemplo', 'a n@e.com']) {
        expect(() => Lead.create(makeInput({ email }))).toThrow(LeadInvalidEmailError);
      }
    });

    it('rejeita sessionId vazio', () => {
      expect(() => Lead.create(makeInput({ sessionId: '  ' }))).toThrow(LeadSessionRequiredError);
    });

    it('normaliza email para lowercase e trima o nome', () => {
      const lead = Lead.create(makeInput({ name: '  Ana Souza  ', email: '  Ana@Exemplo.COM  ' }));
      expect(lead.name).toBe('Ana Souza');
      expect(lead.email).toBe('ana@exemplo.com');
    });

    it('assume sourceType quali-research por padrão', () => {
      expect(Lead.create(makeInput()).sourceType).toBe('quali-research');
    });

    it('preserva o sourceType informado', () => {
      const lead = Lead.create(makeInput({ sourceType: 'ai-squad-session' }));
      expect(lead.sourceType).toBe('ai-squad-session');
    });

    it('grava createdBySub como null quando não informado', () => {
      expect(Lead.create(makeInput()).createdBySub).toBeNull();
      expect(Lead.create(makeInput({ createdBySub: 'kc-sub-123' })).createdBySub).toBe('kc-sub-123');
    });

    it('gera id próprio e carimba createdAt', () => {
      const lead = Lead.create(makeInput());
      expect(lead.id).toMatch(/^[0-9a-f-]{36}$/);
      expect(lead.createdAt).toBeInstanceOf(Date);
    });
  });

  describe('reconstitute', () => {
    it('devolve os props sem revalidar', () => {
      const props: LeadProps = {
        id: 'lead-1',
        tenantId: 'tenant-1',
        name: 'Ana',
        email: 'ana@exemplo.com',
        sourceType: 'quali-research',
        sessionId: 'sess-1',
        createdBySub: null,
        createdAt: new Date('2026-08-21T00:00:00Z'),
      };
      expect(Lead.reconstitute(props).toProps()).toEqual(props);
    });
  });
});
