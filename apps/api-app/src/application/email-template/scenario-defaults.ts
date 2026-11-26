import type { EmailLocale } from '../../domain/email-template';

export interface ScenarioDefaultContent {
  subject: string;
  bodyHtml: string;
  ctaLabel: string;
  // `greeting` e `title` são SLOTS DA CASCA de e-mail (`email-shell.ts`): ela
  // monta a saudação e o título do card em volta do `bodyHtml`. São opcionais
  // porque a migração para a casca é gradual — os cenários que ainda guardam o
  // documento HTML inteiro dentro de `bodyHtml` não têm o que colocar aqui, e
  // exigir os campos quebraria todos eles de uma vez.
  greeting?: string;
  title?: string;
}

export type ScenarioDefaults = Record<string, Record<EmailLocale, ScenarioDefaultContent>>;

export const SCENARIO_DEFAULTS: ScenarioDefaults = {
  'auth.password.reset': {
    'pt-BR': {
      subject: 'Redefinição de senha',
      bodyHtml:
        '<p>Olá,</p><p>Recebemos uma solicitação para redefinir a senha da sua conta.</p><p>Clique no botão abaixo para criar uma nova senha. Este link expira em 1 hora.</p><p>Se você não solicitou a redefinição, ignore este e-mail.</p>',
      ctaLabel: 'Redefinir senha',
    },
    en: {
      subject: 'Password Reset',
      bodyHtml:
        '<p>Hello,</p><p>We received a request to reset your account password.</p><p>Click the button below to create a new password. This link expires in 1 hour.</p><p>If you did not request a reset, please ignore this email.</p>',
      ctaLabel: 'Reset password',
    },
    es: {
      subject: 'Restablecimiento de contraseña',
      bodyHtml:
        '<p>Hola,</p><p>Recibimos una solicitud para restablecer la contraseña de tu cuenta.</p><p>Haz clic en el botón de abajo para crear una nueva contraseña. Este enlace expira en 1 hora.</p><p>Si no solicitaste el restablecimiento, ignora este correo.</p>',
      ctaLabel: 'Restablecer contraseña',
    },
  },
  'onboarding.invite.customer_admin': {
    'pt-BR': {
      subject: 'Bem-vindo(a) à Flint, {{nome_admin}}! Sua conta está pronta.',
      bodyHtml: `<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;color:#1a1a2e">
  <div style="background:#6C2BD9;padding:32px 40px;border-radius:12px 12px 0 0">
    <h1 style="color:#fff;margin:0;font-size:24px;font-weight:700">Bem-vindo(a) à Flint!</h1>
  </div>
  <div style="background:#fff;padding:40px;border:1px solid #e8e8f0;border-top:none;border-radius:0 0 12px 12px">
    <p style="font-size:16px;margin:0 0 16px">Olá, <strong>{{nome_admin}}</strong>,</p>
    <p style="color:#444;line-height:1.6;margin:0 0 24px">Sua conta de administrador na plataforma <strong>Flint</strong> para a empresa <strong>{{nome_cliente}}</strong> foi criada com sucesso.</p>
    <div style="background:#f5f0ff;border-left:4px solid #6C2BD9;padding:20px 24px;border-radius:8px;margin:0 0 32px">
      <p style="margin:0 0 8px;font-size:12px;color:#6C2BD9;font-weight:700;text-transform:uppercase;letter-spacing:.5px">Sua senha temporária</p>
      <p style="margin:0;font-size:26px;font-weight:700;letter-spacing:4px;color:#1a1a2e;font-family:monospace">{{senha_temporaria}}</p>
      <p style="margin:8px 0 0;font-size:12px;color:#888">Anote esta senha — ela não será exibida novamente.</p>
    </div>
    <p style="color:#444;line-height:1.6;margin:0 0 24px">Por segurança, recomendamos que você <strong>redefina sua senha</strong> logo após o primeiro acesso. Clique no botão abaixo para criar uma senha permanente:</p>
    <div style="text-align:center;margin:0 0 32px">
      <a href="{{link_redefinir_senha}}" style="display:inline-block;background:#6C2BD9;color:#fff;text-decoration:none;padding:14px 36px;border-radius:8px;font-size:16px;font-weight:600">Redefinir minha senha</a>
    </div>
    <p style="font-size:13px;color:#888;border-top:1px solid #e8e8f0;padding-top:24px;margin:0">⏱️ O link de redefinição expira em <strong>30 minutos</strong>. Após expirar, acesse a plataforma e use a opção <em>"Esqueci minha senha"</em> para obter um novo link.<br><br>Se você não esperava receber este e-mail, entre em contato com o suporte.</p>
  </div>
</div>`,
      ctaLabel: 'Redefinir minha senha',
    },
    en: {
      subject: 'You have been invited to Flint platform',
      bodyHtml:
        '<p>Hello,</p><p>You have been invited to join the Flint platform as an administrator.</p><p>Click the button below to accept the invitation and set up your account.</p>',
      ctaLabel: 'Accept invitation',
    },
    es: {
      subject: 'Has sido invitado a la plataforma Flint',
      bodyHtml:
        '<p>Hola,</p><p>Has sido invitado a unirte a la plataforma Flint como administrador.</p><p>Haz clic en el botón de abajo para aceptar la invitación y configurar tu cuenta.</p>',
      ctaLabel: 'Aceptar invitación',
    },
  },
  'onboarding.invite.mjv_member': {
    'pt-BR': {
      subject: 'Você foi adicionado a um cliente na plataforma Flint',
      bodyHtml: `<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;color:#1a1a2e">
  <div style="background:#6C2BD9;padding:32px 40px;border-radius:12px 12px 0 0">
    <h1 style="color:#fff;margin:0;font-size:24px;font-weight:700">Você foi adicionado à Flint!</h1>
  </div>
  <div style="background:#fff;padding:40px;border:1px solid #e8e8f0;border-top:none;border-radius:0 0 12px 12px">
    <p style="font-size:16px;margin:0 0 16px">Olá, <strong>{{nome_convidado}}</strong>,</p>
    <p style="color:#444;line-height:1.6;margin:0 0 24px">Você foi adicionado como consultor interno da empresa <strong>{{nome_cliente}}</strong> na plataforma <strong>Flint</strong>.</p>
    <p style="color:#444;line-height:1.6;margin:0 0 32px">Acesse a plataforma com sua conta Google para visualizar os dados do cliente.</p>
    <div style="text-align:center;margin:0 0 32px">
      <a href="{{link_plataforma}}" style="display:inline-block;background:#6C2BD9;color:#fff;text-decoration:none;padding:14px 36px;border-radius:8px;font-size:16px;font-weight:600">Acessar a plataforma</a>
    </div>
    <p style="font-size:13px;color:#888;border-top:1px solid #e8e8f0;padding-top:24px;margin:0">Se você não esperava receber este e-mail, entre em contato com o suporte.</p>
  </div>
</div>`,
      ctaLabel: 'Acessar a plataforma',
    },
    en: {
      subject: 'You have been added to a client on the Flint platform',
      bodyHtml:
        '<p>Hello, <strong>{{nome_convidado}}</strong>,</p><p>You have been added as an internal consultant for <strong>{{nome_cliente}}</strong> on the Flint platform.</p><p>Access the platform with your Google account: <a href="{{link_plataforma}}">Access Flint</a></p>',
      ctaLabel: 'Access Flint',
    },
    es: {
      subject: 'Has sido añadido a un cliente en la plataforma Flint',
      bodyHtml:
        '<p>Hola, <strong>{{nome_convidado}}</strong>,</p><p>Has sido añadido como consultor interno de <strong>{{nome_cliente}}</strong> en la plataforma Flint.</p><p>Accede a la plataforma con tu cuenta de Google: <a href="{{link_plataforma}}">Acceder a Flint</a></p>',
      ctaLabel: 'Acceder a Flint',
    },
  },
  // Convite por LINK DE ACEITE. Nasce ao lado de `...customer_member` em vez de
  // substituí-lo (D8): aquele é construído sobre `{{senha_temporaria}}` +
  // `{{link_redefinir_senha}}` e diz "expira em 30 minutos" — incompatível com um
  // link de 7 dias. E é EDITÁVEL pelo mjv-admin: linhas já customizadas no banco
  // continuariam pedindo `{{senha_temporaria}}`, que passaria a renderizar vazio.
  //
  // Sem `{{nome_convidado}}`: no convite não se sabe o nome de quem é convidado
  // (D7) — ele é informado pela própria pessoa, na tela de aceite.
  'onboarding.invite.accept': {
    'pt-BR': {
      subject: 'Você foi convidado para a {{nome_cliente}} na Flint',
      greeting: 'Olá,',
      title: 'Você foi convidado para a {{nome_cliente}}',
      // FRAGMENTO, não documento: a casca (`email-shell.ts`) é que traz wrapper,
      // card, hero e rodapé. HTML de layout aqui produziria documento dentro de
      // documento.
      bodyHtml:
        '<p><strong>{{nome_quem_convidou}}</strong> convidou você para fazer parte da <strong>{{nome_cliente}}</strong> na Flint — a plataforma de personas sintéticas e pesquisa qualitativa da MJV. Use o botão abaixo para criar sua senha e ativar seu acesso.</p><p>Este convite vale por <strong>{{validade_dias}} dias</strong>. Depois disso, peça um novo convite a quem administra a sua organização.</p>',
      ctaLabel: 'Aceitar convite',
    },
    en: {
      subject: 'You have been invited to {{nome_cliente}} on Flint',
      bodyHtml:
        '<p>Hello,</p><p><strong>{{nome_quem_convidou}}</strong> invited you to join <strong>{{nome_cliente}}</strong> on the Flint platform.</p><p>Click below to create your password and activate your access: <a href="{{link_aceite}}">Accept invitation</a></p><p>This invitation is valid for <strong>{{validade_dias}} days</strong>. After that, ask your organization administrator for a new one.</p>',
      ctaLabel: 'Accept invitation',
    },
    es: {
      subject: 'Has sido invitado a {{nome_cliente}} en Flint',
      bodyHtml:
        '<p>Hola,</p><p><strong>{{nome_quem_convidou}}</strong> te invitó a unirte a <strong>{{nome_cliente}}</strong> en la plataforma Flint.</p><p>Haz clic abajo para crear tu contraseña y activar tu acceso: <a href="{{link_aceite}}">Aceptar invitación</a></p><p>Esta invitación es válida por <strong>{{validade_dias}} días</strong>. Después de eso, solicita una nueva al administrador de tu organización.</p>',
      ctaLabel: 'Aceptar invitación',
    },
  },
  'onboarding.invite.customer_member': {
    'pt-BR': {
      subject: 'Você foi convidado para a plataforma Flint!',
      bodyHtml: `<div style="font-family:Inter,Arial,sans-serif;max-width:600px;margin:0 auto;color:#1a1a2e">
  <div style="background:#6C2BD9;padding:32px 40px;border-radius:12px 12px 0 0">
    <h1 style="color:#fff;margin:0;font-size:24px;font-weight:700">Você foi convidado para a Flint!</h1>
  </div>
  <div style="background:#fff;padding:40px;border:1px solid #e8e8f0;border-top:none;border-radius:0 0 12px 12px">
    <p style="font-size:16px;margin:0 0 16px">Olá, <strong>{{nome_convidado}}</strong>,</p>
    <p style="color:#444;line-height:1.6;margin:0 0 24px">Você foi convidado para fazer parte da empresa <strong>{{nome_cliente}}</strong> na plataforma <strong>Flint</strong>.</p>
    <div style="background:#f5f0ff;border-left:4px solid #6C2BD9;padding:20px 24px;border-radius:8px;margin:0 0 32px">
      <p style="margin:0 0 8px;font-size:12px;color:#6C2BD9;font-weight:700;text-transform:uppercase;letter-spacing:.5px">Sua senha temporária</p>
      <p style="margin:0;font-size:26px;font-weight:700;letter-spacing:4px;color:#1a1a2e;font-family:monospace">{{senha_temporaria}}</p>
      <p style="margin:8px 0 0;font-size:12px;color:#888">Anote esta senha — ela não será exibida novamente.</p>
    </div>
    <p style="color:#444;line-height:1.6;margin:0 0 24px">Por segurança, recomendamos que você <strong>redefina sua senha</strong> logo após o primeiro acesso. Clique no botão abaixo para criar uma senha permanente:</p>
    <div style="text-align:center;margin:0 0 32px">
      <a href="{{link_redefinir_senha}}" style="display:inline-block;background:#6C2BD9;color:#fff;text-decoration:none;padding:14px 36px;border-radius:8px;font-size:16px;font-weight:600">Acessar minha conta</a>
    </div>
    <p style="font-size:13px;color:#888;border-top:1px solid #e8e8f0;padding-top:24px;margin:0">⏱️ O link de redefinição expira em <strong>30 minutos</strong>. Após expirar, acesse a plataforma e use a opção <em>"Esqueci minha senha"</em> para obter um novo link.<br><br>Se você não esperava receber este e-mail, entre em contato com o suporte.</p>
  </div>
</div>`,
      ctaLabel: 'Acessar minha conta',
    },
    en: {
      subject: 'You have been invited to Flint platform',
      bodyHtml:
        '<p>Hello, <strong>{{nome_convidado}}</strong>,</p><p>You have been invited to join <strong>{{nome_cliente}}</strong> on the Flint platform.</p><p>Your temporary password is: <strong>{{senha_temporaria}}</strong></p><p>Click the button below to set up your account: {{link_redefinir_senha}}</p>',
      ctaLabel: 'Access my account',
    },
    es: {
      subject: 'Has sido invitado a la plataforma Flint',
      bodyHtml:
        '<p>Hola, <strong>{{nome_convidado}}</strong>,</p><p>Has sido invitado a unirte a <strong>{{nome_cliente}}</strong> en la plataforma Flint.</p><p>Tu contraseña temporal es: <strong>{{senha_temporaria}}</strong></p><p>Haz clic en el botón de abajo para configurar tu cuenta: {{link_redefinir_senha}}</p>',
      ctaLabel: 'Acceder a mi cuenta',
    },
  },
};
