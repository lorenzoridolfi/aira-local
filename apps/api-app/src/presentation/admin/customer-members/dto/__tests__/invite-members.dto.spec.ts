import { describe, it, expect } from 'vitest';
import { InviteMembersSchema } from '../invite-members.dto';

function parse(members: unknown[]) {
  return InviteMembersSchema.safeParse({ members });
}

describe('InviteMembersSchema', () => {
  // D7 / RN-CLA-002 — o critério de aceite é convidar só com e-mail e perfil.
  it('convite sem nome passa', () => {
    const r = parse([{ email: 'ana@cliente.com', role: 'customer-member' }]);

    expect(r.success).toBe(true);
    expect(r.success && r.data.members[0]).toEqual({
      email: 'ana@cliente.com',
      role: 'customer-member',
      name: undefined,
    });
  });

  it('convite sem role passa — o use case aplica o default', () => {
    expect(parse([{ email: 'ana@cliente.com' }]).success).toBe(true);
  });

  it('nome em branco vira undefined em vez de 400', () => {
    // O modal pode mandar o campo vazio; isso não é erro de entrada. Quem
    // precisa de nome (só o ramo MJV) tem fallback no use case.
    const r = parse([{ name: '   ', email: 'ana@cliente.com' }]);

    expect(r.success).toBe(true);
    expect(r.success && r.data.members[0]!.name).toBeUndefined();
  });

  it('nome informado é preservado, aparado', () => {
    const r = parse([{ name: '  Ana Lima  ', email: 'ana@cliente.com' }]);

    expect(r.success && r.data.members[0]!.name).toBe('Ana Lima');
  });

  // ⚠️ A razão de existir do `.trim()`: `Invitation.create()` REPROVA e-mail com
  // espaço nas bordas (valida antes de normalizar, igual a `CustomerMember`).
  // Se este trim sumir, colar de uma planilha vira "e-mail inválido".
  it('apara espaços do e-mail ANTES de validar', () => {
    const r = parse([{ email: '  Ana@Cliente.com  ' }]);

    expect(r.success).toBe(true);
    expect(r.success && r.data.members[0]!.email).toBe('Ana@Cliente.com');
  });

  it('e-mail inválido é recusado', () => {
    const r = parse([{ email: 'não-é-email' }]);

    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0]?.message).toBe('E-mail inválido');
  });

  it('role fora do enum é recusada', () => {
    expect(parse([{ email: 'ana@cliente.com', role: 'mjv-admin' }]).success).toBe(false);
    expect(parse([{ email: 'ana@cliente.com', role: 'root' }]).success).toBe(false);
  });

  it('lista vazia é recusada', () => {
    const r = parse([]);

    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0]?.message).toBe('Informe ao menos um membro');
  });
});
