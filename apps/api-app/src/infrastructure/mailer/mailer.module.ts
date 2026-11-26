import { Module } from '@nestjs/common';
import * as nodemailer from 'nodemailer';
import { env } from '../../config/env';
import { SesMailerService, MAILER_SERVICE } from './ses-mailer.service';

/**
 * Hosts em que o SMTP não sai da máquina — na prática, o Mailhog do ambiente
 * local (`docker compose up -d mailhog`, inbox em http://localhost:8025).
 */
const LOCAL_SMTP_HOSTS = ['localhost', '127.0.0.1', '::1', 'mailhog'];

export interface SmtpTransportOptions {
  host: string;
  port: number;
  secure: boolean;
  requireTLS: boolean;
  auth: { user: string; pass: string };
}

/** Host cujo SMTP não sai da máquina. Default é o seguro: desconhecido = remoto. */
export function ehCapturaLocal(host: string): boolean {
  return LOCAL_SMTP_HOSTS.includes(host.trim().toLowerCase());
}

/**
 * Nó da árvore MIME que o nodemailer monta. Só o necessário para caminhar nela.
 */
interface NoMime {
  content?: unknown;
  getHeader?: (chave: string) => unknown;
  setHeader?: (chave: string, valor: string) => unknown;
  childNodes?: NoMime[];
}

function percorrer(no: NoMime | undefined, visitar: (no: NoMime) => void): void {
  if (!no) return;
  visitar(no);
  no.childNodes?.forEach((filho) => percorrer(filho, visitar));
}

function tipoDe(no: NoMime): string {
  const ct = no.getHeader?.('Content-Type');
  return typeof ct === 'string' ? ct : '';
}

/**
 * SÓ PARA A CAIXA LOCAL: dois ajustes que fazem a prévia do Mailhog v1.0.1
 * mostrar o e-mail como ele realmente é. Nada disso vale para host remoto — o
 * que sai para o SES não é tocado.
 *
 * Os dois consertam bugs da UI do Mailhog, medidos em `js/controllers.js`:
 *
 * 1. **`type="text/html"` fora do `multipart/related`.** O nodemailer escreve
 *    esse parâmetro fixo (`lib/mail-composer/index.js:474,480`) e a RFC 2387 o
 *    exige, mas o Mailhog casa `text/html` por SUBSTRING em dois pontos:
 *
 *      // 504, getMessageHTML
 *      if (message.Content.Headers[header][0].match("text/html"))
 *          return $scope.tryDecode(message.Content);   // devolve o multipart CRU
 *
 *      // 474, findMatchingMIME
 *      if (part.MIME.Parts[p].Headers["Content-Type"][0].match(mime + ";?.*"))
 *          return part.MIME.Parts[p];                  // casa o CONTAINER
 *
 *    Com o parâmetro presente ele conclui que a mensagem inteira é HTML e
 *    renderiza boundaries, headers e o base64 do PNG como se fossem a página —
 *    o e-mail aparece sem estilo nenhum.
 *
 * 2. **`cid:` trocado por data URI.** O `$cidMap` do Mailhog (`:358-368`) só
 *    varre partes de PRIMEIRO nível — há um `// FIXME - nested mime parts can't
 *    be downloaded` no próprio arquivo. A nossa `image/png` fica no nível 2
 *    (dentro do `multipart/related`, que por sua vez está no `multipart/
 *    alternative` criado pela parte de texto), então o mapa sai vazio, o
 *    `replace("cid:…")` não troca nada e o logo vira ícone quebrado.
 *
 * O mapa é montado a partir do `Content-ID` REAL de cada parte inline, não de
 * uma constante. Isso é de propósito: se o `cid` do `<img>` divergir do
 * `Content-ID` do anexo, a troca não acontece e a imagem aparece quebrada na
 * prévia — o erro de fiação continua visível, que é o que se quer de um
 * ambiente de teste. A estrutura MIME não muda: o anexo inline continua na
 * mensagem, idêntico ao que vai para produção.
 */
export function compatibilizarComMailhog(mail: { message?: NoMime }, done: () => void): void {
  const porCid = new Map<string, string>();

  percorrer(mail.message, (no) => {
    const cid = no.getHeader?.('Content-ID');
    if (typeof cid !== 'string' || !Buffer.isBuffer(no.content)) return;
    const tipo = (tipoDe(no) || 'application/octet-stream').split(';')[0]!.trim();
    // `Content-ID` viaja entre < >; a referência no corpo vem sem eles.
    porCid.set(cid.replace(/^<|>$/g, ''), `data:${tipo};base64,${no.content.toString('base64')}`);
  });

  percorrer(mail.message, (no) => {
    const tipo = tipoDe(no);

    if (tipo.startsWith('multipart/related')) {
      // Sem o `; type=...`. O boundary não vive neste header — o nodemailer o
      // acrescenta ao serializar —, então reescrever assim é seguro.
      no.setHeader?.('Content-Type', 'multipart/related');
      return;
    }

    if (tipo.startsWith('text/html') && typeof no.content === 'string' && porCid.size > 0) {
      let html = no.content;
      for (const [cid, dataUri] of porCid) html = html.split(`cid:${cid}`).join(dataUri);
      no.content = html;
    }
  });

  done();
}

export function buildSmtpTransportOptions(
  host: string,
  port: number,
  user: string,
  pass: string,
): SmtpTransportOptions {
  const isLocalCapture = ehCapturaLocal(host);
  return {
    host,
    port,
    secure: false,
    requireTLS: !isLocalCapture,
    auth: { user, pass },
  };
}

@Module({
  providers: [
    {
      provide: 'MAIL_TRANSPORTER',
      useFactory: () => {
        if (!env.SES_SMTP_USER || !env.SES_SMTP_PASS) {
          // Dev/test sem credenciais SMTP: descarta os emails silenciosamente
          return nodemailer.createTransport({ jsonTransport: true });
        }
        const transporter = nodemailer.createTransport(
          buildSmtpTransportOptions(env.SES_SMTP_HOST, env.SES_SMTP_PORT, env.SES_SMTP_USER, env.SES_SMTP_PASS),
        );

        // Concessão à caixa local, pelo mesmo critério de host do `requireTLS`:
        // o que sai para o SES não é tocado.
        if (ehCapturaLocal(env.SES_SMTP_HOST)) {
          transporter.use('stream', compatibilizarComMailhog);
        }

        return transporter;
      },
    },
    {
      provide: MAILER_SERVICE,
      useClass: SesMailerService,
    },
  ],
  exports: [MAILER_SERVICE],
})
export class MailerModule {}
