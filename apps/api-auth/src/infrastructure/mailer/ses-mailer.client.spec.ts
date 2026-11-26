import { beforeEach, describe, expect, it, vi } from 'vitest';

// `env` real valida vars via Zod e chama process.exit fora do runtime; aqui só o
// remetente é lido. vi.mock é içado acima dos imports.
vi.mock('../../config/env', () => ({
  env: { SES_FROM_EMAIL: 'aira@mjv.com.br' },
}));

import type { Transporter } from 'nodemailer';
import { SesMailerClient } from './ses-mailer.client';

function makeClient() {
  const sendMail = vi.fn();
  const transporter = { sendMail } as unknown as Transporter;
  return { sendMail, client: new SesMailerClient(transporter) };
}

const RESET_LINK = 'https://aira.mjv.com.br/reset?token=abc';

describe('SesMailerClient', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('envia o e-mail de reset com remetente do env, assunto e as duas versões do corpo', async () => {
    const { sendMail, client } = makeClient();
    sendMail.mockResolvedValue({ messageId: 'msg-1' });

    await client.sendPasswordResetEmail('alice@customer.com', RESET_LINK);

    expect(sendMail).toHaveBeenCalledTimes(1);
    const enviado = sendMail.mock.calls[0]?.[0] as {
      from: string;
      to: string;
      subject: string;
      text: string;
      html: string;
    };
    expect(enviado.from).toBe('aira@mjv.com.br');
    expect(enviado.to).toBe('alice@customer.com');
    expect(enviado.subject).toBe('Redefinição de senha — Flint');
    // O link tem de aparecer nas duas versões: cliente sem HTML recebe só a text.
    expect(enviado.text).toContain(RESET_LINK);
    expect(enviado.html).toContain(`href="${RESET_LINK}"`);
  });

  it('propaga o erro do transporter em vez de engolir a falha de envio', async () => {
    const { sendMail, client } = makeClient();
    sendMail.mockRejectedValue(new Error('SES indisponivel'));

    await expect(client.sendPasswordResetEmail('alice@customer.com', RESET_LINK)).rejects.toThrow(
      'SES indisponivel',
    );
  });

  // ── Mascaramento do destinatário no log ────────────────────────────────────
  // O endereço é dado pessoal e o log deste serviço vai para o CloudWatch. O que
  // estes casos fixam é que NENHUM caminho — sucesso ou falha — registra o
  // endereço inteiro.
  it.each([
    ['alice@customer.com', 'a***@customer.com'],
    ['ab@customer.com', 'a***@customer.com'],
    // `atIndex <= 1` cai no mascaramento total: com 1 caractere antes do @ não há
    // o que preservar sem entregar o endereço.
    ['a@customer.com', '***'],
    ['sem-arroba', '***'],
  ])('mascara %s como %s no log de sucesso', async (email, mascarado) => {
    const { sendMail, client } = makeClient();
    sendMail.mockResolvedValue({ messageId: 'msg-1' });
    const log = vi.spyOn(
      (client as unknown as { logger: { log: (o: unknown) => void } }).logger,
      'log',
    );

    await client.sendPasswordResetEmail(email, RESET_LINK);

    expect(log).toHaveBeenCalledWith({
      event: 'email.sent',
      type: 'password-reset',
      to: mascarado,
    });
  });

  it('loga a falha com o destinatário mascarado e a mensagem do erro', async () => {
    const { sendMail, client } = makeClient();
    sendMail.mockRejectedValue(new Error('SES indisponivel'));
    const error = vi.spyOn(
      (client as unknown as { logger: { error: (o: unknown) => void } }).logger,
      'error',
    );

    await expect(client.sendPasswordResetEmail('alice@customer.com', RESET_LINK)).rejects.toThrow();

    expect(error).toHaveBeenCalledWith({
      event: 'email.failed',
      type: 'password-reset',
      to: 'a***@customer.com',
      error: 'SES indisponivel',
    });
  });
});
