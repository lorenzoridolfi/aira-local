import { describe, it, expect } from 'vitest';
import { CustomerAccount } from '../customer-account.entity';
import { CustomerNameRequiredError } from '../customer-account.errors';
import type { CustomerAccountProps } from '../customer-account.entity';
import type { TenantToolsEnabled } from '../../shared/tenant-tools.types';

/** Props completas para `reconstitute`, com os opcionais já preenchidos. */
function propsCompletas(over: Partial<CustomerAccountProps> = {}): CustomerAccountProps {
  return {
    id: 'cus-1',
    name: 'Acme',
    slug: 'acme',
    status: 'active',
    planId: 'plan-1',
    disabledAt: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...over,
  };
}

describe('CustomerAccount Entity', () => {
  describe('create', () => {
    it('nasce em trial, sem plano e sem disabledAt', () => {
      const account = CustomerAccount.create({ name: 'Acme' });

      expect(account.status).toBe('trial');
      expect(account.planId).toBeNull();
      expect(account.disabledAt).toBeNull();
      expect(account.id).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('remove espaços das pontas do nome', () => {
      expect(CustomerAccount.create({ name: '  Acme  ' }).name).toBe('Acme');
    });

    it.each([
      ['vazio', ''],
      ['só espaços', '   '],
    ])('recusa nome %s', (_caso, nome) => {
      expect(() => CustomerAccount.create({ name: nome })).toThrow(CustomerNameRequiredError);
    });
  });

  describe('slug', () => {
    it.each([
      ['Acme Corp', 'acme-corp'],
      ['Ação & Cia', 'acao-cia'],
      ['  Já  Foi  ', 'ja-foi'],
      ['---Traço---', 'traco'],
      ['MAIÚSCULAS', 'maiusculas'],
    ])('slugifica %s em %s', (nome, esperado) => {
      expect(CustomerAccount.create({ name: nome }).slug).toBe(esperado);
    });

    it('withSlugSuffix devolve uma NOVA instância, sem tocar na original', () => {
      const original = CustomerAccount.reconstitute(propsCompletas({ slug: 'acme' }));

      const comSufixo = original.withSlugSuffix(2);

      expect(comSufixo.slug).toBe('acme-2');
      expect(original.slug).toBe('acme');
      expect(comSufixo).not.toBe(original);
    });
  });

  describe('updateDetails', () => {
    it('atualiza só os campos presentes e mexe no updatedAt', () => {
      const account = CustomerAccount.reconstitute(propsCompletas());

      account.updateDetails({ legalName: 'Acme LTDA', cnpj: '00.000.000/0001-00' });

      const props = account.toProps();
      expect(props.legalName).toBe('Acme LTDA');
      expect(props.cnpj).toBe('00.000.000/0001-00');
      expect(props.name).toBe('Acme');
      expect(props.updatedAt.getTime()).toBeGreaterThan(props.createdAt.getTime());
    });

    it('aceita null explícito para limpar um campo', () => {
      const account = CustomerAccount.reconstitute(propsCompletas({ phone: '11999999999' }));

      account.updateDetails({ phone: null });

      expect(account.toProps().phone).toBeNull();
    });

    it('preenche contato, site e endereço', () => {
      const account = CustomerAccount.reconstitute(propsCompletas());
      const address = { cep: '01001-000', city: 'São Paulo', state: 'SP' };

      account.updateDetails({
        tradeName: 'Acme',
        contactEmail: 'contato@acme.com',
        phone: '1133334444',
        website: 'https://acme.com',
        address,
      });

      const props = account.toProps();
      expect(props.tradeName).toBe('Acme');
      expect(props.contactEmail).toBe('contato@acme.com');
      expect(props.phone).toBe('1133334444');
      expect(props.website).toBe('https://acme.com');
      expect(props.address).toEqual(address);
    });

    it('renomeia com trim quando o nome vem preenchido', () => {
      const account = CustomerAccount.reconstitute(propsCompletas());

      account.updateDetails({ name: '  Novo Nome  ' });

      expect(account.name).toBe('Novo Nome');
    });

    it.each([
      ['vazio', ''],
      ['só espaços', '   '],
    ])('recusa renomear para nome %s', (_caso, nome) => {
      const account = CustomerAccount.reconstitute(propsCompletas());

      expect(() => account.updateDetails({ name: nome })).toThrow(CustomerNameRequiredError);
    });

    it('NAO altera o slug ao renomear — o slug é a identidade pública e é estável', () => {
      const account = CustomerAccount.reconstitute(propsCompletas({ slug: 'acme' }));

      account.updateDetails({ name: 'Outra Coisa' });

      expect(account.slug).toBe('acme');
    });
  });

  describe('rename (deprecado)', () => {
    it('delega para updateDetails', () => {
      const account = CustomerAccount.reconstitute(propsCompletas());

      account.rename('  Renomeado  ');

      expect(account.name).toBe('Renomeado');
    });

    it('mantém a validação de nome vazio', () => {
      const account = CustomerAccount.reconstitute(propsCompletas());

      expect(() => account.rename('')).toThrow(CustomerNameRequiredError);
    });
  });

  describe('ciclo de vida', () => {
    it('assignPlan ativa a conta e grava o plano', () => {
      const account = CustomerAccount.create({ name: 'Acme' });

      account.assignPlan('plan-9');

      expect(account.planId).toBe('plan-9');
      expect(account.status).toBe('active');
    });

    it('disable marca disabledAt e muda o status', () => {
      const account = CustomerAccount.reconstitute(propsCompletas());

      account.disable();

      expect(account.status).toBe('disabled');
      expect(account.disabledAt).toBeInstanceOf(Date);
    });

    it('disable NAO apaga o plano — a conta desativada preserva a que plano pertencia', () => {
      const account = CustomerAccount.reconstitute(propsCompletas({ planId: 'plan-1' }));

      account.disable();

      expect(account.planId).toBe('plan-1');
    });
  });

  describe('toProps', () => {
    it('devolve uma cópia — mexer no retorno não altera a entidade', () => {
      const account = CustomerAccount.reconstitute(propsCompletas());

      const props = account.toProps();
      props.name = 'Adulterado';

      expect(account.name).toBe('Acme');
    });

    it('reconstitute preserva os campos computados que vêm do repositório', () => {
      const account = CustomerAccount.reconstitute(
        propsCompletas({ memberCount: 7, seatsLimit: 10 })
      );

      const props = account.toProps();
      expect(props.memberCount).toBe(7);
      expect(props.seatsLimit).toBe(10);
    });
  });


  describe('updateTools', () => {
    it('create() deixa toolsEnabled como null', () => {
      const account = CustomerAccount.create({ name: 'Acme' });
      expect(account.toolsEnabled).toBeNull();
    });

    it('updateTools() seta toolsEnabled e atualiza updatedAt', () => {
      const account = CustomerAccount.create({ name: 'Acme' });
      const before = account.updatedAt;
      const tools: TenantToolsEnabled = {
        personas_sinteticas: true,
        pesquisa_quali: false,
        workspaces: true,
        ai_squad: false,
      };

      account.updateTools(tools);

      expect(account.toolsEnabled).toEqual(tools);
      expect(account.updatedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
    });

    it('toProps().toolsEnabled reflete o valor após updateTools()', () => {
      const account = CustomerAccount.create({ name: 'Acme' });
      const tools: TenantToolsEnabled = {
        personas_sinteticas: false,
        pesquisa_quali: true,
        workspaces: false,
        ai_squad: true,
      };

      account.updateTools(tools);

      expect(account.toProps().toolsEnabled).toEqual(tools);
    });
  });
});
