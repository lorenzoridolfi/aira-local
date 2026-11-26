import nodemailer from 'nodemailer';
import {
  buildSmtpTransportOptions,
  ehCapturaLocal,
  compatibilizarComMailhog,
} from '../mailer.module';

// Regressão do convite que saía "enviado" sem e-mail nenhum (14/09/2026): o
// Mailhog não implementa STARTTLS, então `requireTLS: true` derrubava a conexão
// com `500 Unrecognised command` antes de qualquer entrega. Como o envio é
// engolido em auditoria `warning`, a falha não aparecia para quem convidava —
// daí o teste travar a decisão em vez de confiar no teste manual.

const USER = 'AKIAEXEMPLO';
const PASS = 'senha-smtp';

describe('buildSmtpTransportOptions', () => {
  describe('host local (Mailhog): não exige STARTTLS', () => {
    it.each(['localhost', '127.0.0.1', '::1', 'mailhog'])('%s', host => {
      expect(buildSmtpTransportOptions(host, 1025, USER, PASS).requireTLS).toBe(false);
    });

    it('ignora caixa e espaços em volta do host', () => {
      expect(buildSmtpTransportOptions('  LocalHost  ', 1025, USER, PASS).requireTLS).toBe(false);
    });
  });

  describe('host remoto: exige STARTTLS', () => {
    it('SES', () => {
      expect(
        buildSmtpTransportOptions('email-smtp.us-east-1.amazonaws.com', 587, USER, PASS).requireTLS,
      ).toBe(true);
    });

    // O default é o seguro: host desconhecido é tratado como remoto.
    it('host desconhecido', () => {
      expect(buildSmtpTransportOptions('smtp.exemplo.com.br', 587, USER, PASS).requireTLS).toBe(true);
    });

    // `localhost` como SUBSTRING não pode liberar TLS — só o host exato.
    it('não confunde host que apenas contém "localhost"', () => {
      expect(buildSmtpTransportOptions('localhost.exemplo.com', 587, USER, PASS).requireTLS).toBe(true);
    });
  });

  it('repassa host, porta e credenciais sem alterar, e nunca usa `secure`', () => {
    expect(buildSmtpTransportOptions('email-smtp.us-east-1.amazonaws.com', 587, USER, PASS)).toEqual({
      host: 'email-smtp.us-east-1.amazonaws.com',
      port: 587,
      // `secure: false` + `requireTLS` é STARTTLS na 587 — não é conexão em claro.
      secure: false,
      requireTLS: true,
      auth: { user: USER, pass: PASS },
    });
  });
});

describe('ehCapturaLocal', () => {
  it.each(['localhost', '127.0.0.1', '::1', 'mailhog', '  LocalHost  '])('local: %s', (host) => {
    expect(ehCapturaLocal(host)).toBe(true);
  });

  it.each(['email-smtp.us-east-1.amazonaws.com', 'smtp.exemplo.com.br', 'localhost.exemplo.com'])(
    'remoto: %s',
    (host) => {
      expect(ehCapturaLocal(host)).toBe(false);
    },
  );
});

/**
 * O ajuste só vale para a caixa local. O que importa medir é o resultado na
 * mensagem SERIALIZADA, não a chamada dos setters — por isso os testes compõem
 * de verdade com o nodemailer, em `streamTransport`.
 */
describe('compatibilizarComMailhog', () => {
  const PNG = Buffer.from('89504e470d0a1a0a', 'hex');

  async function compor(
    comPlugin: boolean,
    over: { cidNoHtml?: string; semAnexo?: boolean } = {},
  ): Promise<string> {
    const t = nodemailer.createTransport({ streamTransport: true, buffer: true });
    if (comPlugin) t.use('stream', compatibilizarComMailhog);
    const info = await t.sendMail({
      from: 'a@b.com',
      to: 'z@z.com',
      subject: 'x',
      text: 'texto',
      html: `<b>html</b><img src="cid:${over.cidNoHtml ?? 'logo'}">`,
      attachments: over.semAnexo
        ? []
        : [
            {
              filename: 'l.png',
              content: PNG,
              cid: 'logo',
              contentType: 'image/png',
              contentDisposition: 'inline',
            },
          ],
    });
    return (info as unknown as { message: Buffer }).message.toString('utf8');
  }

  describe('1. type="text/html" do multipart/related', () => {
    it('sem o plugin o nodemailer escreve o parâmetro que quebra a prévia', async () => {
      expect(await compor(false)).toContain('type="text/html"');
    });

    it('com o plugin o parâmetro sai', async () => {
      expect(await compor(true)).not.toContain('type="text/html"');
    });

    it('o boundary do related é preservado — sem ele a mensagem não parseia', async () => {
      expect(/multipart\/related;\s*boundary=/i.test(await compor(true))).toBe(true);
    });
  });

  describe('2. cid: trocado por data URI', () => {
    it('sem o plugin o corpo mantém a referência cid:, que o Mailhog não resolve', async () => {
      const raw = await compor(false);
      expect(raw).toMatch(/src=3?D?"?cid:/);
      expect(raw).not.toContain('data:image/png;base64');
    });

    it('com o plugin o corpo passa a carregar a imagem embutida', async () => {
      const raw = await compor(true);
      expect(raw).toContain('data:image/png;base64');
      expect(raw).not.toMatch(/src=3?D?"?cid:logo/);
    });

    it('⚠️ NÃO mascara cid divergente — o erro de fiação segue visível', async () => {
      // `<img src="cid:errado">` contra um anexo `Content-ID: <logo>`: nada a
      // trocar, e a prévia mostra a imagem quebrada, como deve.
      const raw = await compor(true, { cidNoHtml: 'errado' });
      expect(raw).not.toContain('data:image/png;base64');
      expect(raw).toMatch(/cid:errado/);
    });

    it('a parte inline CONTINUA na mensagem — a estrutura é a de produção', async () => {
      const raw = await compor(true);
      expect(raw).toMatch(/Content-Type: image\/png/i);
      expect(raw).toContain('<logo>');
      expect(raw).toMatch(/Content-Disposition: inline/i);
    });

    it('sem anexo inline, o corpo não é tocado', async () => {
      const raw = await compor(true, { semAnexo: true });
      expect(raw).not.toContain('data:image/png;base64');
    });
  });

  describe('invariantes', () => {
    it('as três partes continuam lá', async () => {
      const raw = await compor(true);
      expect(raw).toMatch(/Content-Type: text\/plain/i);
      expect(raw).toMatch(/Content-Type: text\/html/i);
      expect(raw).toMatch(/Content-Type: image\/png/i);
    });

    it('não explode com mensagem sem árvore MIME', () => {
      expect(() => compatibilizarComMailhog({}, () => undefined)).not.toThrow();
    });

    it('chama o done exatamente uma vez', () => {
      let n = 0;
      compatibilizarComMailhog({}, () => {
        n += 1;
      });
      expect(n).toBe(1);
    });
  });
});
