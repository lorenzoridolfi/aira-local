import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SendInvitationEmailService } from '../send-invitation-email.service';
import type { GetMessageUseCase } from '../../email-template/get-message.usecase';
import type { IMailerService } from '../../../infrastructure/mailer/ses-mailer.service';
import type { InternalAuditRepository } from '../../../domain/internal-audit/internal-audit.repository';

const TENANT = '11111111-1111-4111-8111-111111111111';

const TEMPLATE = {
  scenarioId: 'onboarding.invite.accept',
  locale: 'pt-BR',
  subject: 'Convite para {{nome_cliente}}',
  // Fragmento, como o default real depois da migração para a casca: sem `<a>`,
  // porque `{{link_aceite}}` é o href do CTA que a casca monta.
  bodyHtml:
    '<p>{{nome_quem_convidou}} convidou você para {{nome_cliente}}.</p>' +
    '<p>Vale {{validade_dias}} dias.</p>',
  ctaLabel: 'Aceitar convite',
  greeting: 'Olá,',
  title: 'Você foi convidado para a {{nome_cliente}}',
  isDefault: true,
};

describe('SendInvitationEmailService', () => {
  let execute: ReturnType<typeof vi.fn>;
  let sendWelcomeEmail: ReturnType<typeof vi.fn>;
  let save: ReturnType<typeof vi.fn>;
  let service: SendInvitationEmailService;

  beforeEach(() => {
    execute = vi.fn().mockResolvedValue(TEMPLATE);
    sendWelcomeEmail = vi.fn().mockResolvedValue(undefined);
    save = vi.fn().mockResolvedValue(undefined);
    service = new SendInvitationEmailService(
      { execute } as unknown as GetMessageUseCase,
      { sendWelcomeEmail } as unknown as IMailerService,
      { save } as unknown as InternalAuditRepository,
    );
  });

  const enviar = (over: Partial<Parameters<SendInvitationEmailService['send']>[0]> = {}) =>
    service.send({
      to: 'convidado@cliente.com',
      plainToken: 'TOKEN-EM-CLARO-abc123',
      customerName: 'Acme',
      invitedBy: 'Ana Souza',
      tenantId: TENANT,
      actor: 'Ana Souza',
      ...over,
    });

  function corpoEnviado(): string {
    return sendWelcomeEmail.mock.calls[0]![0].bodyHtml as string;
  }

  it('usa o cenário de link de aceite, não o de senha temporária', async () => {
    await enviar();

    expect(execute).toHaveBeenCalledWith({
      scenarioId: 'onboarding.invite.accept',
      locale: 'pt-BR',
    });
  });

  it('substitui TODAS as variáveis — nenhum {{ sobra no corpo nem no assunto', async () => {
    await enviar();

    const { subject, bodyHtml } = sendWelcomeEmail.mock.calls[0]![0];
    expect(bodyHtml).not.toContain('{{');
    expect(subject).not.toContain('{{');
  });

  it('monta o link de aceite com a env pública e o token em claro', async () => {
    await enviar({ plainToken: 'TOK123' });

    expect(corpoEnviado()).toContain('/convite/TOK123');
    expect(SendInvitationEmailService.buildAcceptLink('TOK123')).toMatch(/\/convite\/TOK123$/);
  });

  it('não duplica a barra quando a env termina com /', () => {
    // Um secret preenchido como "https://app.aira.com.br/" produziria
    // `//convite/...` — o link abriria, mas a URL feia vaza para o e-mail.
    const link = SendInvitationEmailService.buildAcceptLink('X');
    expect(link).not.toContain('//convite');
  });

  it('a validade no corpo vem da constante do domínio, não de literal', async () => {
    await enviar();

    expect(corpoEnviado()).toContain('7 dias');
  });

  it('sem nome de quem convidou, usa fallback legível em vez da variável crua', async () => {
    await enviar({ invitedBy: null });

    expect(corpoEnviado()).not.toContain('{{nome_quem_convidou}}');
    expect(corpoEnviado()).toContain('A administração da sua organização');
  });

  // ── Identidade visual: o e-mail sai pela casca ────────────────────────────

  it('o corpo enviado é o documento da casca, não o fragmento cru', async () => {
    await enviar();

    const corpo = corpoEnviado();
    expect(corpo).toContain('#F4F1EC'); // wrapper bege da identidade
    expect(corpo).toContain('aira'); // rodapé / logo
    expect(corpo).toContain('MJV Tecnologia');
    // O fragmento do template continua lá dentro, embrulhado.
    expect(corpo).toContain('convidou você para');
  });

  it('não sobra nada do layout roxo anterior', async () => {
    await enviar();

    expect(corpoEnviado()).not.toContain('#6C2BD9');
  });

  it('o convite NÃO tem bloco de senha temporária (D-ECI-03)', async () => {
    await enviar();

    // O ticket tracejado é o slot de credencial da casca; no convite por link de
    // aceite não existe senha — quem é convidado a define na tela de aceite.
    expect(corpoEnviado()).not.toContain('Senha temporária');
  });

  it('o href do CTA vem de buildAcceptLink, não do corpo do template', async () => {
    await enviar({ plainToken: 'TOK-CTA' });

    expect(corpoEnviado()).toContain('/convite/TOK-CTA');
  });

  // ── Escape: HTML sim, assunto não ─────────────────────────────────────────

  it('escapa o nome do cliente dentro do HTML', async () => {
    await enviar({ customerName: '<script>alert(1)</script>' });

    const corpo = corpoEnviado();
    expect(corpo).not.toContain('<script>');
    expect(corpo).toContain('&lt;script&gt;');
  });

  it('⚠️ NÃO escapa o assunto — ele é texto puro no envelope do e-mail', async () => {
    // Escapar aqui faria "Peixoto & Cia" chegar como "Peixoto &amp; Cia" na
    // linha de assunto da caixa de entrada.
    await enviar({ customerName: 'Peixoto & Cia' });

    const { subject } = sendWelcomeEmail.mock.calls[0]![0];
    expect(subject).toBe('Convite para Peixoto & Cia');
  });

  // ── Guard de corpo em formato de documento (D-ECI-07 / ECI-11) ────────────

  it('corpo salvo como DOCUMENTO cai no padrão e não aninha documentos', async () => {
    execute.mockResolvedValue({
      ...TEMPLATE,
      isDefault: false,
      bodyHtml:
        '<div style="background:#6C2BD9;padding:32px"><h1>Layout antigo</h1></div>',
    });

    await enviar();

    const corpo = corpoEnviado();
    expect(corpo).toBeTruthy();
    // Um <body>/<html> só — o do documento da casca.
    expect(corpo.match(/<body\b/gi)?.length ?? 0).toBe(1);
    expect(corpo.match(/<html\b/gi)?.length ?? 0).toBe(1);
    expect(corpo).not.toContain('Layout antigo');
    expect(corpo).not.toContain('#6C2BD9');
  });

  it('corpo em formato de documento NÃO impede o envio — só troca o conteúdo', async () => {
    execute.mockResolvedValue({
      ...TEMPLATE,
      isDefault: false,
      bodyHtml: '<html><body><p>oi</p></body></html>',
    });

    await enviar();

    expect(sendWelcomeEmail).toHaveBeenCalledTimes(1);
  });

  it('corpo em formato de documento vira auditoria warning, sem vazar o corpo', async () => {
    execute.mockResolvedValue({
      ...TEMPLATE,
      isDefault: false,
      bodyHtml: '<html><body><p>segredo do corpo</p></body></html>',
    });

    await enviar();

    const eventos = save.mock.calls.map((c) => c[0].toProps?.() ?? c[0]);
    const ignorado = eventos.find((e) => e.event === 'Template de convite ignorado');
    expect(ignorado).toBeDefined();
    expect(ignorado.severity).toBe('warning');
    expect(ignorado.detail).not.toContain('segredo do corpo');
  });

  it('fragmento legítimo NÃO dispara o guard', async () => {
    await enviar();

    const eventos = save.mock.calls.map((c) => c[0].toProps?.() ?? c[0]);
    expect(eventos.some((e) => e.event === 'Template de convite ignorado')).toBe(false);
  });

  describe('parte em texto puro', () => {
    function textoEnviado(): string {
      return sendWelcomeEmail.mock.calls[0]![0].bodyText as string;
    }

    it('envia bodyText junto do HTML', async () => {
      await enviar();

      expect(typeof textoEnviado()).toBe('string');
      expect(textoEnviado().length).toBeGreaterThan(0);
    });

    it('carrega o link de aceite — sem ele a parte de texto é inútil', async () => {
      await enviar({ plainToken: 'TOK-TEXTO' });

      expect(textoEnviado()).toContain('/convite/TOK-TEXTO');
    });

    it('não sobra tag HTML nem variável por substituir', async () => {
      await enviar();

      expect(textoEnviado()).not.toMatch(/<[^>]+>/);
      expect(textoEnviado()).not.toContain('{{');
    });

    it('não repete a auditoria do guard de documento — corpoUtilizavel roda uma vez só', async () => {
      execute.mockResolvedValue({
        ...TEMPLATE,
        bodyHtml: '<html><body><p>documento inteiro</p></body></html>',
      });

      await enviar();

      const avisos = save.mock.calls
        .map((c) => c[0]!.toProps?.() ?? c[0]!)
        .filter((a: { event: string }) => a.event === 'Template de convite ignorado');
      expect(avisos).toHaveLength(1);
    });
  });

  describe('logo embutido (cid)', () => {
    function anexos() {
      return sendWelcomeEmail.mock.calls[0]![0].attachments as
        | Array<Record<string, unknown>>
        | undefined;
    }

    it('anexa o logo como parte inline, com o cid que o corpo referencia', async () => {
      await enviar();

      const logo = anexos()?.[0];
      expect(logo).toBeDefined();
      expect(logo!.cid).toBe('aira-logo');
      expect(logo!.contentType).toBe('image/png');
      // Sem `inline` o cliente lista como anexo comum em vez de resolver o cid:.
      expect(logo!.contentDisposition).toBe('inline');
      expect(Buffer.isBuffer(logo!.content)).toBe(true);
      expect((logo!.content as Buffer).subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    });

    it('o cid do anexo é EXATAMENTE o do <img> do corpo — se divergirem, a imagem quebra', async () => {
      await enviar();

      const cid = anexos()![0]!.cid as string;
      expect(corpoEnviado()).toContain(`src="cid:${cid}"`);
    });

    it('o corpo não carrega mais a URL remota do logo', async () => {
      await enviar();

      expect(corpoEnviado()).not.toContain('aira-logo-email.png');
    });
  });

  it('audita o envio bem-sucedido', async () => {
    await enviar();

    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0].toProps?.() ?? save.mock.calls[0]![0]).toMatchObject({
      event: 'E-mail de convite enviado',
      severity: 'info',
    });
  });

  describe('falha de envio', () => {
    it('NÃO propaga — o convite já existe e o assento já está reservado', async () => {
      sendWelcomeEmail.mockRejectedValue(new Error('SES indisponível'));

      await expect(enviar()).resolves.toBeUndefined();
    });

    it('audita como warning, com o e-mail e o motivo', async () => {
      sendWelcomeEmail.mockRejectedValue(new Error('SES indisponível'));

      await enviar();

      const auditado = save.mock.calls[0]![0].toProps?.() ?? save.mock.calls[0]![0];
      expect(auditado).toMatchObject({ event: 'Falha no envio de convite', severity: 'warning' });
      expect(auditado.detail).toContain('convidado@cliente.com');
      expect(auditado.detail).toContain('SES indisponível');
    });

    it('⚠️ NUNCA grava o token na auditoria — ela é lida por pessoas', async () => {
      sendWelcomeEmail.mockRejectedValue(new Error('SES indisponível'));

      await enviar({ plainToken: 'TOKEN-SECRETO-XYZ' });

      const auditado = save.mock.calls[0]![0].toProps?.() ?? save.mock.calls[0]![0];
      expect(JSON.stringify(auditado)).not.toContain('TOKEN-SECRETO-XYZ');
    });

    it('cenário ausente no banco também é tratado como falha de envio', async () => {
      // É o modo de falha real: GetMessageUseCase lança quando não há linha em
      // `email_scenarios`, mesmo com o default escrito no código.
      execute.mockRejectedValue(new Error('Cenário não encontrado'));

      await expect(enviar()).resolves.toBeUndefined();
      expect(sendWelcomeEmail).not.toHaveBeenCalled();
      const auditado = save.mock.calls[0]![0].toProps?.() ?? save.mock.calls[0]![0];
      expect(auditado.severity).toBe('warning');
    });
  });
});
