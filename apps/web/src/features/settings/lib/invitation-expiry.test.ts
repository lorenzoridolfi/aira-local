import { describe, expect, it } from 'vitest';
import { formatarValidadeRestante } from './invitation-expiry';

const AGORA = new Date('2026-09-11T12:00:00.000Z');
const emHoras = (h: number) => new Date(AGORA.getTime() + h * 3_600_000).toISOString();

describe('formatarValidadeRestante', () => {
  it('conta os dias cheios que faltam', () => {
    expect(formatarValidadeRestante(emHoras(24 * 7), AGORA)).toBe('expira em 7 dias');
    expect(formatarValidadeRestante(emHoras(24 * 3), AGORA)).toBe('expira em 3 dias');
  });

  it('singular no último dia', () => {
    expect(formatarValidadeRestante(emHoras(30), AGORA)).toBe('expira em 1 dia');
  });

  // ⚠️ Arredonda para BAIXO: com 6 dias e meio restantes, "7 dias" prometeria um
  // dia que não existe — e quem conta com ele perde o convite.
  it('arredonda para baixo, nunca para cima', () => {
    expect(formatarValidadeRestante(emHoras(24 * 6 + 12), AGORA)).toBe('expira em 6 dias');
    expect(formatarValidadeRestante(emHoras(24 * 7 - 1), AGORA)).toBe('expira em 6 dias');
  });

  it('abaixo de 24 horas, conta em horas', () => {
    expect(formatarValidadeRestante(emHoras(23), AGORA)).toBe('expira em 23 horas');
    expect(formatarValidadeRestante(emHoras(1.5), AGORA)).toBe('expira em 1 hora');
  });

  it('abaixo de 1 hora, não finge precisão', () => {
    expect(formatarValidadeRestante(emHoras(0.5), AGORA)).toBe('expira em menos de 1 hora');
  });

  // A listagem do backend só devolve convites usáveis, mas a aba pode estar
  // aberta desde antes do vencimento. "expira em 0 dias" seria pior.
  it('já vencido diz expirado', () => {
    expect(formatarValidadeRestante(emHoras(-1), AGORA)).toBe('expirado');
    expect(formatarValidadeRestante(AGORA.toISOString(), AGORA)).toBe('expirado');
  });

  it('data inválida não quebra a linha da tabela', () => {
    expect(formatarValidadeRestante('não é data', AGORA)).toBe('—');
  });
});
