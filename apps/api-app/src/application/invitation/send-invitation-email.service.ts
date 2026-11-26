import { Inject, Injectable } from '@nestjs/common';
import { MAILER_SERVICE, type IMailerService } from '../../infrastructure/mailer/ses-mailer.service';
import {
  INTERNAL_AUDIT_REPOSITORY,
  type InternalAuditRepository,
} from '../../domain/internal-audit/internal-audit.repository';
import { InternalAudit } from '../../domain/internal-audit/internal-audit.entity';
import { GetMessageUseCase } from '../email-template/get-message.usecase';
import { escaparHtml, renderEmailShell } from '../email-template/email-shell';
import { htmlParaTexto, renderEmailText } from '../email-template/email-text';
import {
  AIRA_LOGO_EMAIL_PNG_BASE64,
  EMAIL_LOGO_CID,
  EMAIL_LOGO_FILENAME,
} from '../email-template/aira-logo-email.base64';
import { SCENARIO_DEFAULTS } from '../email-template/scenario-defaults';
import { INVITATION_TTL_DAYS } from '../../domain/invitation/invitation.entity';
import { env } from '../../config/env';

export const INVITE_ACCEPT_SCENARIO = 'onboarding.invite.accept';

export interface SendInvitationEmailInput {
  to: string;
  /** Token EM CLARO. Só existe aqui e no corpo do e-mail — nunca é persistido. */
  plainToken: string;
  customerName: string;
  invitedBy: string | null;
  tenantId: string;
  actor: string;
}

/**
 * Envio do e-mail de convite, compartilhado por CONVIDAR, REENVIAR e
 * RECONVIDAR-EXPIRADO — os três produzem o mesmo e-mail com um token novo.
 *
 * **Falha de envio NÃO reverte o convite** (RN-CLA-021). O convite já está no
 * banco e o assento já está reservado; desfazer por causa do SES deixaria quem
 * administra sem registro do que tentou fazer. A falha vira auditoria `warning` e
 * o fluxo segue — e existe reenvio para tentar de novo.
 */
@Injectable()
export class SendInvitationEmailService {
  constructor(
    private readonly getMessage: GetMessageUseCase,
    @Inject(MAILER_SERVICE) private readonly mailer: IMailerService,
    @Inject(INTERNAL_AUDIT_REPOSITORY) private readonly auditRepo: InternalAuditRepository,
  ) {}

  /**
   * Guard de D-ECI-07 — protege contra corpo salvo em formato de DOCUMENTO.
   *
   * A casca embrulha o `bodyHtml`. Se a linha em `email_messages` guardar um
   * documento HTML inteiro, o resultado é documento dentro de documento: header
   * roxo antigo aninhado no card da identidade nova.
   *
   * Isto NÃO é hipótese remota: `UpsertMessageSchema` valida `bodyHtml` como
   * `z.string().min(1)` e o `PUT /admin/email-messages` está no ar. Qualquer
   * mjv-admin pode salvar um documento hoje ou amanhã — por isso o tratamento é
   * em runtime, e não uma migration que só limparia o passado.
   *
   */
  private corpoUtilizavel(bodyHtml: string, input: SendInvitationEmailInput): string {
    if (!SendInvitationEmailService.pareceDocumento(bodyHtml)) return bodyHtml;

    const padrao = SCENARIO_DEFAULTS[INVITE_ACCEPT_SCENARIO]?.['pt-BR']?.bodyHtml ?? '';

    void this.auditRepo
      .save(
        InternalAudit.create({
          event: 'Template de convite ignorado',
          severity: 'warning',
          actor: input.actor,
          detail: `${INVITE_ACCEPT_SCENARIO}/pt-BR: corpo salvo em formato de documento HTML; usando o padrão`,
          timestamp: new Date(),
          tenantId: input.tenantId,
        }),
      )
      .catch(() => undefined);

    return padrao;
  }

  /** `<html>`/`<body>`/`<head>` em qualquer posição, ou um `<div ... style=` de abertura. */
  private static pareceDocumento(bodyHtml: string): boolean {
    if (/<(html|body|head)\b/i.test(bodyHtml)) return true;
    const abertura = bodyHtml.trimStart();
    return /^<div\b[^>]*\sstyle=/i.test(abertura);
  }

  /** Monta a URL que o convidado abre. É o único lugar que conhece esse formato. */
  static buildAcceptLink(plainToken: string): string {
    // ⚠️ `APP_PUBLIC_URL` tem default de desenvolvimento. Num ambiente sem a env
    // no secret, o boot NÃO falha e este link sai apontando para localhost.
    return `${env.APP_PUBLIC_URL.replace(/\/+$/, '')}/convite/${plainToken}`;
  }

  async send(input: SendInvitationEmailInput): Promise<void> {
    try {
      const template = await this.getMessage.execute({
        scenarioId: INVITE_ACCEPT_SCENARIO,
        locale: 'pt-BR',
      });

      const linkAceite = SendInvitationEmailService.buildAcceptLink(input.plainToken);
      const quemConvidou = input.invitedBy ?? 'A administração da sua organização';

      const substituir = (texto: string, escapar: (v: string) => string) =>
        texto
          .replaceAll('{{link_aceite}}', escapar(linkAceite))
          .replaceAll('{{validade_dias}}', String(INVITATION_TTL_DAYS))
          .replaceAll('{{nome_cliente}}', escapar(input.customerName))
          // Sem o header de nome do ator, o convite ainda precisa fazer sentido —
          // daí o fallback em vez de deixar a variável crua no corpo.
          .replaceAll('{{nome_quem_convidou}}', escapar(quemConvidou));

      const semEscape = (v: string) => v;
      const substituirTexto = (texto: string) => substituir(texto, semEscape);
      const substituirHtml = (texto: string) => substituir(texto, escaparHtml);

      // Uma chamada só: `corpoUtilizavel` grava auditoria quando descarta um
      // template em formato de documento, e chamá-lo de novo para a versão em
      // texto duplicaria o registro.
      const corpo = this.corpoUtilizavel(template.bodyHtml, input);

      const rodape =
        'Você recebeu este e-mail porque foi convidado(a) para um espaço na Flint. ' +
        'Se não reconhece, ignore esta mensagem — sem o link, nada acontece.';

      const bodyHtml = renderEmailShell({
        assetsBaseUrl: env.EMAIL_ASSETS_BASE_URL ?? env.APP_PUBLIC_URL,
        // O logo VIAJA NA MENSAGEM (parte inline abaixo), então não depende de
        // `assetsBaseUrl` — que segue valendo só para o hero.
        logoSrc: `cid:${EMAIL_LOGO_CID}`,
        preheader: 'Você foi convidado(a) para a Flint. Use o link para criar sua senha.',
        greeting: substituirHtml(template.greeting),
        title: substituirHtml(template.title),
        bodyHtml: substituirHtml(corpo),
        ctaLabel: substituirHtml(template.ctaLabel),
        ctaHref: linkAceite,
        credential: null,
        footerTenant: input.customerName,
        footerNote: rodape,
      });

      // Texto puro: tira as tags ANTES de substituir, para que um valor com `<`
      // não seja comido como se fosse tag.
      const bodyText = renderEmailText({
        greeting: substituirTexto(template.greeting),
        title: substituirTexto(template.title),
        body: substituirTexto(htmlParaTexto(corpo)),
        ctaLabel: substituirTexto(template.ctaLabel),
        ctaHref: linkAceite,
        credential: null,
        footerNote: rodape,
      });

      await this.mailer.sendWelcomeEmail({
        to: input.to,
        subject: substituirTexto(template.subject),
        bodyHtml,
        bodyText,
        attachments: [
          {
            filename: EMAIL_LOGO_FILENAME,
            content: Buffer.from(AIRA_LOGO_EMAIL_PNG_BASE64, 'base64'),
            cid: EMAIL_LOGO_CID,
            contentType: 'image/png',
            // Sem `inline` o cliente lista como anexo comum (com clipe) em vez
            // de resolver o `cid:` do corpo.
            contentDisposition: 'inline',
          },
        ],
      });

      await this.auditRepo.save(
        InternalAudit.create({
          event: 'E-mail de convite enviado',
          severity: 'info',
          actor: input.actor,
          detail: input.to,
          timestamp: new Date(),
          tenantId: input.tenantId,
        }),
      );
    } catch (erro) {
      const motivo = erro instanceof Error ? erro.message : 'Erro desconhecido';
      await this.auditRepo.save(
        InternalAudit.create({
          event: 'Falha no envio de convite',
          severity: 'warning',
          actor: input.actor,
          // ⚠️ `input.to` e o motivo, NUNCA o token: a auditoria é lida por
          // pessoas e um token em claro ali valeria como a própria credencial.
          detail: `${input.to}: ${motivo}`,
          timestamp: new Date(),
          tenantId: input.tenantId,
        }),
      );
    }
  }
}
