import { describe, expect, it } from 'vitest';
import { isMjvEmail } from './members';

describe('isMjvEmail', () => {
  it.each(['ana@mjv.com.br', 'ANA@MJV.COM.BR', ' ana@mjv.com '])('%s é MJV', (email) => {
    expect(isMjvEmail(email)).toBe(true);
  });

  it.each(['ana@cliente.com', 'ana@mjvx.com', 'mjv@cliente.com', 'ana@sub.mjv.com.br', '', null, undefined])(
    '%s não é MJV',
    (email) => {
      expect(isMjvEmail(email)).toBe(false);
    },
  );
});
