import { describe, expect, it } from 'vitest';
import {
  AIRA_LOGO_EMAIL_PNG_BASE64,
  EMAIL_LOGO_CID,
  EMAIL_LOGO_FILENAME,
} from './aira-logo-email.base64';

/**
 * O logo é um blob base64 de 3.836 caracteres numa linha só. Ninguém revisa isso
 * a olho, e um truncamento num merge produziria exatamente o bug que a mudança
 * veio fechar — imagem quebrada no e-mail, sem erro em lugar nenhum. Estes
 * testes decodificam o blob e leem o cabeçalho do PNG.
 *
 * Referência do formato: assinatura de 8 bytes, depois o chunk IHDR, com largura
 * e altura em big-endian nos offsets 16 e 20.
 */
const PNG = Buffer.from(AIRA_LOGO_EMAIL_PNG_BASE64, 'base64');

describe('AIRA_LOGO_EMAIL_PNG_BASE64', () => {
  it('decodifica para um PNG válido', () => {
    expect(PNG.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(PNG.subarray(12, 16).toString('ascii')).toBe('IHDR');
  });

  it('tem 240x90 — o @2x do logo servido a 120x45 no e-mail', () => {
    expect(PNG.readUInt32BE(16)).toBe(240);
    expect(PNG.readUInt32BE(20)).toBe(90);
  });

  it('é RGBA de 8 bits — o fundo transparente sobre o hero depende disso', () => {
    expect(PNG[24]).toBe(8); // bit depth
    expect(PNG[25]).toBe(6); // color type 6 = truecolor com alpha
  });

  it('está íntegro: termina no chunk IEND e tem o tamanho esperado', () => {
    expect(PNG.subarray(-8, -4).toString('ascii')).toBe('IEND');
    expect(PNG.length).toBe(2877);
  });

  it('expõe cid e filename estáveis — o cid é o contrato com o <img> do corpo', () => {
    expect(EMAIL_LOGO_CID).toBe('aira-logo');
    expect(EMAIL_LOGO_FILENAME).toBe('flint-logo.png');
  });
});
