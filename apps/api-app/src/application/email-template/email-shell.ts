/**
 * Casca visual dos e-mails da Flint.
 *
 * Função PURA: todo o contexto externo (URL de assets, textos, links) chega por
 * parâmetro. Nada de `env`, Nest, Prisma ou mailer aqui — assim a casca é testável
 * sem stub de módulo e pode ser chamada de qualquer camada.
 *
 * A estrutura (wrapper bege, card de 520px, hero com background-image + VML,
 * ticket tracejado, CTA bulletproof e rodapé) é o molde de `apps/web/email/welcome.html`,
 * apenas parametrizado em slots.
 */
const COR_PRIMARIA = '#9665EF';

const FONTE = "'DM Sans','Helvetica Neue',Helvetica,Arial,sans-serif";
const LOGO_LARGURA = 120;
const LOGO_ALTURA = 45;
const HERO_ALTURA = 320;

export interface EmailShellCredential {
  label: string;
  value: string;
}

export interface EmailShellInput {
  assetsBaseUrl: string;
  /**
   * `src` do logo. Quando ausente, é derivado de `assetsBaseUrl` — o caminho
   * remoto, que depende do front publicado e da env certa no ambiente.
   *
   * Quem envia de verdade passa `cid:…` e anexa o PNG como parte inline da
   * mensagem (ver `aira-logo-email.base64.ts`): aí o logo não depende de URL
   * nenhuma. O hero continua remoto — `background-image` com `cid:` não é
   * confiável entre clientes.
   */
  logoSrc?: string;
  preheader: string;
  greeting: string;
  title: string;
  bodyHtml: string;
  ctaLabel: string;
  ctaHref: string;
  credential?: EmailShellCredential | null;
  footerTenant: string;
  footerNote: string;
}

export function escaparHtml(valor: string): string {
  return valor
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function normalizarBase(base: string): string {
  return base.replace(/\/+$/, '');
}

function renderTicket(credential: EmailShellCredential): string {
  return `
                <tr>
                  <td style="padding-bottom:24px;">
                    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#FAFAF7;border:1px dashed rgba(15,15,15,0.4);border-radius:6px;">
                      <tr>
                        <td style="padding:14px 16px;font-family:${FONTE};">
                          <p style="margin:0 0 4px 0;font-size:10px;line-height:1.4;color:#6B6B6B;">
                            ${escaparHtml(credential.label)}
                          </p>
                          <p style="margin:0;font-family:'Courier New',Courier,monospace;font-size:14px;font-weight:500;color:#0F0F0F;letter-spacing:0.04em;">
                            ${escaparHtml(credential.value)}
                          </p>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>`;
}

function renderCta(ctaLabel: string, ctaHref: string): string {
  const label = escaparHtml(ctaLabel);
  const href = escaparHtml(ctaHref);

  // Botão bulletproof: Outlook (Word) não renderiza padding em <a>, então recebe um
  // v:roundrect; os demais clientes recebem a âncora e escondem o VML via comentário.
  return `
                <tr>
                  <td align="center" style="padding-bottom:16px;">
                    <!--[if mso]>
                    <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word"
                                 href="${href}"
                                 style="height:44px;v-text-anchor:middle;width:220px;"
                                 arcsize="14%" stroke="f" fillcolor="${COR_PRIMARIA}">
                      <w:anchorlock/>
                      <center style="color:#FFFFFF;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:500;">
                        ${label}
                      </center>
                    </v:roundrect>
                    <![endif]-->
                    <!--[if !mso]><!-- -->
                    <a href="${href}"
                       style="background-color:${COR_PRIMARIA};border-radius:6px;color:#FFFFFF;display:inline-block;font-family:${FONTE};font-size:14px;font-weight:500;line-height:44px;padding:0 22px;text-decoration:none;mso-hide:all;">
                      ${label} &nbsp;&rarr;
                    </a>
                    <!--<![endif]-->
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding-top:8px;">
                    <p style="margin:0;font-size:12px;line-height:1.6;color:#6B6B6B;font-family:${FONTE};">
                      Se o botão não funcionar, copie este link no navegador:<br />
                      <span style="font-family:'Courier New',Courier,monospace;font-size:10px;color:#3A3A3A;word-break:break-all;">
                        ${href}
                      </span>
                    </p>
                  </td>
                </tr>`;
}

export function renderEmailShell(input: EmailShellInput): string {
  const base = normalizarBase(input.assetsBaseUrl);
  const heroUrl = escaparHtml(`${base}/assets/welcome-header.jpg`);
  const logoUrl = escaparHtml(input.logoSrc ?? `${base}/assets/flint-logo-email.png`);

  const ticket = input.credential ? renderTicket(input.credential) : '';
  const cta = input.ctaLabel === '' ? '' : renderCta(input.ctaLabel, input.ctaHref);

  return `<!DOCTYPE html>
<html lang="pt-BR" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="x-apple-disable-message-reformatting" />
  <title>${escaparHtml(input.title)}</title>
  <!--[if mso]>
  <style type="text/css">
    table { border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    td, th { mso-line-height-rule: exactly; }
  </style>
  <![endif]-->
  <style type="text/css">
    /* Reset email-safe */
    body, table, td, p, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; border-collapse: collapse; }
    img { -ms-interpolation-mode: bicubic; border: 0; outline: none; text-decoration: none; display: block; }
    body { margin: 0; padding: 0; width: 100% !important; }
    a { text-decoration: none; }

    /* Altura fixa preserva a área do gradiente do hero mesmo com pouco texto */
    .hero-bg { min-height: ${HERO_ALTURA}px; height: ${HERO_ALTURA}px; }

    /* Mobile (<480px) */
    @media only screen and (max-width: 480px) {
      .container { width: 100% !important; }
      .px-40 { padding-left: 24px !important; padding-right: 24px !important; }
      .body-text { max-width: 100% !important; }
      .title { font-size: 28px !important; }
      .hero-bg { min-height: 260px !important; height: 260px !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#F4F1EC;font-family:${FONTE};color:#0F0F0F;">
  <!-- Preheader (oculto, aparece no preview do inbox) -->
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">
    ${escaparHtml(input.preheader)}
  </div>

  <!-- Wrapper full-bleed -->
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#F4F1EC;">
    <tr>
      <td align="center" style="padding:40px 16px;">

        <!-- Container 520px -->
        <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="520" class="container" style="background-color:#FFFFFF;border-radius:6px;box-shadow:0 8px 28px rgba(15,15,15,0.08);overflow:hidden;">

          <!-- Hero: saudação → título → logo sobre a imagem.
               Outlook usa o v:rect com fill type=frame; os demais, o background-image
               inline. O bgcolor sólido e a cor explícita de cada texto garantem que
               a peça continue legível com a imagem bloqueada. -->
          <tr>
            <td valign="top" align="center" class="px-40 hero-bg" bgcolor="#FFFFFF"
                background="${heroUrl}"
                style="background-image:url('${heroUrl}');background-size:cover;background-position:center;background-repeat:no-repeat;padding:8px 40px 24px 40px;">
              <!--[if gte mso 9]>
              <v:rect xmlns:v="urn:schemas-microsoft-com:vml" fill="true" stroke="false"
                      style="position:absolute;width:520px;height:${HERO_ALTURA}px;top:0;left:0;mso-position-horizontal:left;mso-position-vertical:top;">
                <v:fill type="frame" src="${heroUrl}" color="#FFFFFF" />
                <v:textbox inset="0,0,0,0">
              <![endif]-->
              <div>
                <p class="greeting" style="margin:0;font-size:14px;line-height:1.4;color:#6B6B6B;font-family:${FONTE};">
                  ${escaparHtml(input.greeting)}
                </p>
                <h1 class="title" style="margin:0 0 24px 0;font-size:32px;line-height:1.05;font-weight:600;letter-spacing:-0.02em;color:#0F0F0F;font-family:${FONTE};">
                  ${escaparHtml(input.title)}
                </h1>
                <img src="${logoUrl}"
                     alt="flint"
                     width="${LOGO_LARGURA}" height="${LOGO_ALTURA}"
                     style="display:inline-block;width:${LOGO_LARGURA}px;height:${LOGO_ALTURA}px;border:0;outline:none;font-family:${FONTE};font-weight:600;font-size:26px;color:#0F0F0F;" />
              </div>
              <!--[if gte mso 9]>
                </v:textbox>
              </v:rect>
              <![endif]-->
            </td>
          </tr>

          <!-- Corpo -->
          <tr>
            <td align="center" class="px-40" style="padding:8px 40px 40px 40px;">

              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" class="body-text" style="max-width:480px;">
                <tr>
                  <td align="center" style="padding-bottom:24px;font-size:14px;line-height:1.6;color:#3A3A3A;font-family:${FONTE};">
                    ${input.bodyHtml}
                  </td>
                </tr>${ticket}${cta}
              </table>

            </td>
          </tr>

          <!-- Rodapé -->
          <tr>
            <td style="background-color:#FAFAF7;border-top:1px solid #E8E8E5;padding:20px 40px;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
                <tr>
                  <td align="left" style="font-family:${FONTE};font-size:10px;color:#6B6B6B;">
                    <span style="color:#0F0F0F;font-weight:500;">flint</span> &middot; MJV Tecnologia
                  </td>
                  <td align="right" style="font-family:${FONTE};font-size:10px;color:#6B6B6B;">
                    ${escaparHtml(input.footerTenant)}
                  </td>
                </tr>
              </table>
              <p style="margin:8px 0 0 0;font-family:${FONTE};font-size:10px;line-height:1.5;color:rgba(107,107,107,0.85);">
                ${escaparHtml(input.footerNote)}
              </p>
            </td>
          </tr>

        </table>

      </td>
    </tr>
  </table>
</body>
</html>`;
}
