# Templates de e-mail automático — AIRA

> **Versão:** 1.4 — 2026-05-15
> **Escopo:** Catálogo de copy para todos os e-mails transacionais previstos para a plataforma AIRA, em PT-BR, EN e ES.
> **Status:** especificação de copy + documentação do admin de envios. Reflete o sistema implementado em `src/features/settings/components/email-sends/`.
>
> **Mudanças vs 1.3:**
> - Novo cenário 4.2 — **Conta de usuário reativada** (cliente e MJV). Disparo: admin reativa um usuário previamente desativado. Desativar **não** dispara e-mail; só a reativação.
> - IDs: `permissions.account.reactivated` (customer-*) e `permissions.account.reactivated.mjv_member` (MJV interno).
> - Acomoda a ação ativar/desativar disponível ao admin em /settings drill-in de usuários (MembersList).
>
> **Mudanças vs 1.2:**
> - Naming canônico de role (decisão C6 do design doc): `EmailProfile` virou 4 valores alinhados ao `app_role` — `customer-admin`, `customer-member`, `mjv-admin`, `mjv-member`.
> - Convenção de scenario ID (decisão C7): partes snake quando role embarcado — `onboarding.invite.customer_admin`, `permissions.workspace_added.customer_member`, etc.
> - Mapeamento legado → novo: `admin` → `customer-admin`; `user` → `customer-member`; `mjv-member` → `mjv-member` (cobertura por default; promoção a `mjv-admin` é explícita).
> - Variantes pra `mjv-admin` ficam como subset do `mjv-member` quando aplicável; expandir no próximo passe de copy.

**Mudanças vs 1.1:**
- **scenarioIds migraram pra convenção `domain.entity.action[.qualifier]`** (kebab-case) — ex: `onboarding.invite.admin`, `billing.invoice.overdue.d7`. Antes eram semver-like (`1.1`, `2.7.on`). Ver "Anexo — Convenção de IDs".
- Section IDs em inglês: `notifications`, `security`, `billing` (antes PT). Labels de UI continuam em PT-BR.
- Storage keys bumped: `aira:email-messages:v5`, `aira:email-scenarios-overlay:v2` (overrides em IDs antigos ficam órfãos).

**Mudanças vs 1.0:**
- IDs com variantes de fluxo viraram cenários separados no catálogo — ver "Anexo — Convenção de IDs".
- Documentado o comportamento do admin "Envios de e-mail" (role tabs, accordions por categoria, pause, delete, criar custom).
- Atualizada a seção "Próximos passos para o backend" — UI cobre todos cenários (1.4+ via tab Sistema).

---

## Visão geral

### Perfis cobertos

| Perfil | Login | Quem é | Diferencial nos e-mails |
|---|---|---|---|
| `admin` | senha temporária + senha própria | Admin do tenant cliente | Recebe billing, gestão, lifecycle |
| `user` | senha temporária + senha própria | Membro do tenant cliente | Não recebe billing nem lifecycle |
| `mjv-member` | SSO Google `@mjv.com.br` | Time interno MJV | Sem fluxo de senha (SSO); sem billing |

### Idiomas

PT-BR é o **master**. EN e ES são traduções alinhadas pelos mesmos princípios (sentence case, voz direta, sem culpar o usuário). Idioma do envio segue a preferência do destinatário (fallback: PT-BR).

### Convenções de UX writing aplicadas

- **Sentence case em tudo** — assuntos, títulos, botões, badges. Sem `UPPERCASE`.
- **Voz:** `você` (PT-BR), `you` (EN), `tú` (ES). Direta, sem "Por favor" / "Please" / "Por favor" pleonástico.
- **CTAs:** verbo + objeto, ≤ 4 palavras. Ex.: `Acessar painel`, `Open dashboard`, `Abrir panel`.
- **Erros:** `[o que falhou]. [o que fazer].` Nunca `Erro!` ou `Inválido` isolado.
- **Reticências:** `…` (U+2026), nunca `...`.
- **Datas:** formato local (PT-BR: `06/05/2026`; EN: `May 6, 2026`; ES: `6 de mayo de 2026`).
- **Valores monetários:** prefixo da moeda (`R$ 1.290,00` / `$1,290.00` / `1.290,00 €`). Backend resolve por tenant.

### Variáveis disponíveis

#### Globais (todo template pode usar)
| Variável | Descrição | Exemplo |
|---|---|---|
| `{{nome_destinatario}}` | Nome de quem recebe | `Carolina Sonda` |
| `{{nome_admin}}` | Nome do admin do tenant (quem convidou ou referência) | `Bruno Lima` |
| `{{nome_cliente}}` | Nome comercial do tenant | `Itaú` |
| `{{link_acesso}}` | URL principal do CTA do e-mail | `https://aira.mjv.com.br/...` |
| `{{senha_temp}}` | Senha temporária (apenas em fluxos não-SSO) | `Aira-9fn7kv-2026` |

#### Por contexto (adicionar ao backend conforme cenário)
| Variável | Contexto | Exemplo |
|---|---|---|
| `{{valor}}` `{{moeda}}` | Billing | `1290,00` `BRL` |
| `{{vencimento}}` | Billing | `15/05/2026` |
| `{{plano}}` | Billing | `Pro anual` |
| `{{dias_restantes}}` | Trial / cartão expirando | `7` |
| `{{data_expiracao}}` | Trial / cartão / senha temp | `15/05/2026` |
| `{{ultimos_4_cartao}}` | Billing | `4242` |
| `{{recurso}}` | Limite atingido | `personas` |
| `{{usado}}` `{{limite}}` | Limite atingido | `48` `50` |
| `{{nome_dispositivo}}` | Login suspeito | `Chrome em Windows 11` |
| `{{localizacao}}` | Login suspeito | `São Paulo, BR` |
| `{{ip}}` | Login suspeito | `192.0.2.10` |
| `{{horario_acesso}}` | Login suspeito | `06/05/2026 14:32 BRT` |

---

## Categoria 1 — Onboarding e convites

### 1.1 Convite admin (cliente) — envio inicial

- **Trigger:** tenant criado pelo MJV; admin é nomeado.
- **Perfil:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `senha_temp`, `link_acesso`

**PT-BR**
- Subject: `Seu acesso à Aira está pronto — {{nome_cliente}}`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Seu acesso está liberado`
- Body: `Você foi habilitado(a) como admin da {{nome_cliente}} na Aira — a plataforma de personas sintéticas e pesquisa qualitativa da MJV. A partir de agora você pode configurar pilares, convidar o time e ativar o radar de tendências em poucos minutos.\n\nUse a senha temporária abaixo no primeiro acesso. Você poderá alterá-la em seguida.`
- CTA: `Acessar painel`

**EN**
- Subject: `Your Aira access is ready — {{nome_cliente}}`
- Greeting: `Hi {{nome_admin}}`
- Title: `Your access is set`
- Body: `You're now an admin for {{nome_cliente}} on Aira — MJV's platform for synthetic personas and qualitative research. From here you can set up pillars, invite your team, and turn on the trends radar in minutes.\n\nUse the temporary password below on first sign-in. You can change it right after.`
- CTA: `Open dashboard`

**ES**
- Subject: `Tu acceso a Aira está listo — {{nome_cliente}}`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Tu acceso ya está activo`
- Body: `Te activamos como admin de {{nome_cliente}} en Aira — la plataforma de personas sintéticas e investigación cualitativa de MJV. Desde ahora puedes configurar pilares, invitar al equipo y activar el radar de tendencias en minutos.\n\nUsa la contraseña temporal de abajo en el primer acceso. Podrás cambiarla enseguida.`
- CTA: `Abrir panel`

---

### 1.2 Convite user (cliente) — envio inicial

- **Trigger:** admin do tenant adiciona um membro.
- **Perfil:** `user`
- **Variáveis:** `nome_destinatario`, `nome_admin`, `nome_cliente`, `senha_temp`, `link_acesso`

**PT-BR**
- Subject: `Você foi convidado(a) para a Aira — {{nome_cliente}}`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Boas-vindas à Aira`
- Body: `Você foi convidado(a) a acessar o espaço da {{nome_cliente}} na Aira — a plataforma de personas sintéticas e pesquisa qualitativa da MJV. Aqui o time conduz pesquisas, gera insights e dialoga com personas em fluxo contínuo.\n\nUse a senha temporária abaixo no primeiro acesso. Para dúvidas sobre permissões ou pilares, fale com {{nome_admin}}.`
- CTA: `Entrar no espaço`

**EN**
- Subject: `You're invited to Aira — {{nome_cliente}}`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Welcome to Aira`
- Body: `You've been invited to {{nome_cliente}}'s workspace on Aira — MJV's platform for synthetic personas and qualitative research. This is where your team runs studies, generates insights, and chats with personas continuously.\n\nUse the temporary password below on first sign-in. For questions about permissions or pillars, talk to {{nome_admin}}.`
- CTA: `Enter workspace`

**ES**
- Subject: `Te invitaron a Aira — {{nome_cliente}}`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Te damos la bienvenida a Aira`
- Body: `Te invitamos a entrar al espacio de {{nome_cliente}} en Aira — la plataforma de personas sintéticas e investigación cualitativa de MJV. Aquí el equipo realiza estudios, genera insights y dialoga con personas de forma continua.\n\nUsa la contraseña temporal de abajo en el primer acceso. Si tienes dudas sobre permisos o pilares, habla con {{nome_admin}}.`
- CTA: `Entrar al espacio`

---

### 1.3 Convite mjv-member — envio inicial (SSO Google)

- **Trigger:** time MJV adiciona um colega ao painel interno.
- **Perfil:** `mjv-member`
- **Variáveis:** `nome_destinatario`, `link_acesso`
- **Notas:** sem ticket de senha temporária. CTA leva direto pro fluxo "Entrar com Google".

**PT-BR**
- Subject: `Seu acesso MJV à Aira está pronto`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Seu acesso MJV está pronto`
- Body: `Você foi habilitado(a) na Aira — a plataforma de personas sintéticas e pesquisa qualitativa da MJV. Por ser do time, seu acesso usa a conta corporativa @mjv.com.br.\n\nEntre pelo botão abaixo. O login é feito via Google (SSO), sem senha extra.`
- CTA: `Entrar com Google`
- Footer: `Você recebeu este e-mail porque foi adicionado(a) ao time MJV na Aira. Se não reconhece, ignore esta mensagem.`

**EN**
- Subject: `Your MJV access to Aira is ready`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Your MJV access is ready`
- Body: `You've been added to Aira — MJV's platform for synthetic personas and qualitative research. Since you're on the team, you sign in with your @mjv.com.br corporate account.\n\nUse the button below. Sign-in goes through Google (SSO) — no extra password.`
- CTA: `Sign in with Google`
- Footer: `You're getting this email because you were added to the MJV team on Aira. If this looks unfamiliar, ignore this message.`

**ES**
- Subject: `Tu acceso MJV a Aira está listo`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Tu acceso MJV ya está listo`
- Body: `Te activamos en Aira — la plataforma de personas sintéticas e investigación cualitativa de MJV. Como eres del equipo, tu acceso usa la cuenta corporativa @mjv.com.br.\n\nEntra desde el botón de abajo. El login es vía Google (SSO), sin contraseña adicional.`
- CTA: `Entrar con Google`
- Footer: `Recibes este correo porque te agregaron al equipo MJV en Aira. Si no lo reconoces, ignora este mensaje.`

---

### 1.4 Lembrete de convite não aceito

- **Trigger:** convite criado há 3 dias e ainda sem primeiro login. (Repetir D+7, depois expirar D+14.)
- **Perfis:** `admin`, `user`, `mjv-member`
- **IDs no sistema:** split por fluxo de autenticação — `onboarding.reminder.password` (cliente, com `senha_temp`) e `onboarding.reminder.sso` (MJV, via Google).
- **Variáveis:** `nome_destinatario`, `nome_cliente`, `data_expiracao`, `link_acesso` (e `senha_temp` quando não-SSO)
- **Notas:** ignora se o convidado já fez primeiro login.

**PT-BR**
- Subject: `Lembrete: seu convite para a Aira ainda está aberto`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Seu convite ainda está esperando`
- Body (admin/user): `O convite para acessar a {{nome_cliente}} na Aira continua válido. Para entrar, use a senha temporária abaixo. O convite expira em {{data_expiracao}}.`
- Body (mjv-member): `Seu convite para a Aira ainda está aberto. Entre com sua conta @mjv.com.br via Google. O convite expira em {{data_expiracao}}.`
- CTA (admin/user): `Entrar agora`
- CTA (mjv-member): `Entrar com Google`

**EN**
- Subject: `Reminder: your Aira invite is still open`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Your invite is still waiting`
- Body (admin/user): `Your invite to {{nome_cliente}} on Aira is still active. Sign in with the temporary password below. The invite expires on {{data_expiracao}}.`
- Body (mjv-member): `Your Aira invite is still open. Sign in with your @mjv.com.br Google account. The invite expires on {{data_expiracao}}.`
- CTA (admin/user): `Sign in now`
- CTA (mjv-member): `Sign in with Google`

**ES**
- Subject: `Recordatorio: tu invitación a Aira sigue abierta`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Tu invitación todavía está esperando`
- Body (admin/user): `La invitación para entrar a {{nome_cliente}} en Aira sigue activa. Usa la contraseña temporal de abajo. La invitación vence el {{data_expiracao}}.`
- Body (mjv-member): `Tu invitación a Aira sigue abierta. Entra con tu cuenta @mjv.com.br vía Google. La invitación vence el {{data_expiracao}}.`
- CTA (admin/user): `Entrar ahora`
- CTA (mjv-member): `Entrar con Google`

---

### 1.5 Convite revogado

- **Trigger:** admin (ou MJV no caso `mjv-member`) cancela o convite antes do primeiro login.
- **Perfis:** `admin`, `user`, `mjv-member`
- **IDs no sistema:** split por contexto — `onboarding.invite.revoked` (cliente) e `onboarding.invite.revoked-sso` (MJV).
- **Variáveis:** `nome_destinatario`, `nome_cliente`
- **Notas:** sem CTA — é um aviso final.

**PT-BR**
- Subject: `Seu convite para a Aira foi cancelado`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Convite cancelado`
- Body (admin/user): `O convite para acessar a {{nome_cliente}} na Aira foi cancelado e a senha temporária não funciona mais. Se isso parece errado, fale com a pessoa que te convidou.`
- Body (mjv-member): `Seu convite para a Aira foi cancelado pelo time MJV. Se isso parece errado, fale com seu gestor direto.`

**EN**
- Subject: `Your Aira invite was canceled`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Invite canceled`
- Body (admin/user): `The invite to {{nome_cliente}} on Aira was canceled and the temporary password no longer works. If this looks wrong, reach out to whoever invited you.`
- Body (mjv-member): `Your Aira invite was canceled by the MJV team. If this looks wrong, talk to your manager.`

**ES**
- Subject: `Tu invitación a Aira fue cancelada`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Invitación cancelada`
- Body (admin/user): `La invitación a {{nome_cliente}} en Aira fue cancelada y la contraseña temporal ya no funciona. Si esto parece un error, contacta a quien te invitó.`
- Body (mjv-member): `Tu invitación a Aira fue cancelada por el equipo MJV. Si esto parece un error, habla con tu líder.`

---

### 1.6 Convidado completou onboarding (notifica admin que convidou)

- **Trigger:** convidado faz primeiro login.
- **Perfis (destinatário):** `admin` ou `mjv-member` (quem disparou o convite)
- **Variáveis:** `nome_admin` (destinatário), `nome_destinatario` (quem aceitou), `nome_cliente`, `link_acesso`

**PT-BR**
- Subject: `{{nome_destinatario}} entrou na Aira`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Sua convidada entrou no espaço`
- Body: `{{nome_destinatario}} aceitou seu convite e fez o primeiro acesso à {{nome_cliente}} na Aira. Você pode revisar permissões e pilares quando precisar.`
- CTA: `Ver membros`

**EN**
- Subject: `{{nome_destinatario}} joined Aira`
- Greeting: `Hi {{nome_admin}}`
- Title: `Your invitee just joined`
- Body: `{{nome_destinatario}} accepted your invite and signed in to {{nome_cliente}} on Aira for the first time. You can review permissions and pillars whenever you want.`
- CTA: `View members`

**ES**
- Subject: `{{nome_destinatario}} entró a Aira`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Tu invitado/a ya entró`
- Body: `{{nome_destinatario}} aceptó tu invitación y entró por primera vez a {{nome_cliente}} en Aira. Puedes revisar permisos y pilares cuando quieras.`
- CTA: `Ver miembros`

---

## Categoria 2 — Autenticação e segurança

> **Nota geral:** os fluxos de senha (2.1, 2.2, 2.3, 2.6, 2.7) **não se aplicam ao perfil `mjv-member`** — ele autentica via SSO Google e os controles de credencial ficam na conta corporativa.

### 2.1 Esqueci minha senha — link de redefinição

- **Trigger:** usuário pediu redefinição.
- **Perfis:** `admin`, `user`
- **Variáveis:** `nome_destinatario`, `link_acesso`, `data_expiracao` (link)
- **Notas:** link expira em 1h.

**PT-BR**
- Subject: `Redefinir senha da Aira`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Vamos redefinir sua senha`
- Body: `Recebemos um pedido pra redefinir sua senha na Aira. Use o botão abaixo nos próximos 60 minutos. Se não foi você, pode ignorar este e-mail — sua senha atual continua valendo.`
- CTA: `Redefinir senha`

**EN**
- Subject: `Reset your Aira password`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Let's reset your password`
- Body: `We got a request to reset your Aira password. Use the button below within the next 60 minutes. If this wasn't you, ignore this email — your current password still works.`
- CTA: `Reset password`

**ES**
- Subject: `Restablece tu contraseña de Aira`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Vamos a restablecer tu contraseña`
- Body: `Recibimos una solicitud para restablecer tu contraseña en Aira. Usa el botón de abajo en los próximos 60 minutos. Si no fuiste tú, ignora este correo — tu contraseña actual sigue valiendo.`
- CTA: `Restablecer contraseña`

---

### 2.2 Senha alterada com sucesso (confirmação)

- **Trigger:** mudança de senha concluída.
- **Perfis:** `admin`, `user`
- **Variáveis:** `nome_destinatario`, `horario_acesso`
- **Notas:** sem CTA principal; link discreto pra "não fui eu".

**PT-BR**
- Subject: `Sua senha da Aira foi alterada`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Senha atualizada`
- Body: `Sua senha foi alterada em {{horario_acesso}}. Se foi você, está tudo certo. Se não reconhece esta mudança, recupere o acesso imediatamente.`
- CTA: `Não fui eu`

**EN**
- Subject: `Your Aira password was changed`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Password updated`
- Body: `Your password was changed on {{horario_acesso}}. If this was you, you're all set. If you don't recognize this change, recover access right away.`
- CTA: `This wasn't me`

**ES**
- Subject: `Tu contraseña de Aira cambió`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Contraseña actualizada`
- Body: `Tu contraseña cambió el {{horario_acesso}}. Si fuiste tú, todo está en orden. Si no reconoces este cambio, recupera el acceso ahora mismo.`
- CTA: `No fui yo`

---

### 2.3 Senha temporária expirando em 24h

- **Trigger:** convite criado há 6 dias sem primeiro login (senha temp expira em 7).
- **Perfis:** `admin`, `user`
- **Variáveis:** `nome_destinatario`, `data_expiracao`, `link_acesso`, `senha_temp`

**PT-BR**
- Subject: `Sua senha temporária expira amanhã`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Sua senha temporária expira em 24h`
- Body: `Sua senha temporária da Aira expira em {{data_expiracao}}. Faça o primeiro acesso agora pra evitar pedir um novo convite.`
- CTA: `Entrar agora`

**EN**
- Subject: `Your temporary password expires tomorrow`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Your temporary password expires in 24h`
- Body: `Your Aira temporary password expires on {{data_expiracao}}. Sign in now to avoid having to request a new invite.`
- CTA: `Sign in now`

**ES**
- Subject: `Tu contraseña temporal vence mañana`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Tu contraseña temporal vence en 24h`
- Body: `Tu contraseña temporal de Aira vence el {{data_expiracao}}. Entra ahora para no tener que pedir una nueva invitación.`
- CTA: `Entrar ahora`

---

### 2.4 Verificação de e-mail (mudança de endereço)

- **Trigger:** usuário alterou o e-mail da conta — envio para o **novo** endereço pra confirmar.
- **Perfis:** `admin`, `user`, `mjv-member`
- **Variáveis:** `nome_destinatario`, `link_acesso`
- **Notas:** link válido por 24h.

**PT-BR**
- Subject: `Confirme seu novo e-mail na Aira`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Confirme este e-mail`
- Body: `Use o botão abaixo pra confirmar que este endereço é seu. Sem essa confirmação, sua conta continua usando o e-mail anterior. O link vale por 24h.`
- CTA: `Confirmar e-mail`

**EN**
- Subject: `Confirm your new Aira email`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Confirm this email`
- Body: `Use the button below to confirm this address is yours. Without it, your account stays on the previous email. The link is good for 24h.`
- CTA: `Confirm email`

**ES**
- Subject: `Confirma tu nuevo correo en Aira`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Confirma este correo`
- Body: `Usa el botón de abajo para confirmar que esta dirección es tuya. Sin la confirmación, tu cuenta sigue con el correo anterior. El enlace vale por 24h.`
- CTA: `Confirmar correo`

---

### 2.5 Login de novo dispositivo / localização suspeita

- **Trigger:** detector de novo device + IP de país diferente da última sessão.
- **Perfis:** `admin`, `user`, `mjv-member`
- **Variáveis:** `nome_destinatario`, `nome_dispositivo`, `localizacao`, `ip`, `horario_acesso`, `link_acesso`
- **Notas:** sempre informativo — mesmo sendo legítimo, o usuário precisa saber.

**PT-BR**
- Subject: `Novo acesso à sua conta Aira`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Novo acesso detectado`
- Body: `Detectamos um login na sua conta agora há pouco.\n\nDispositivo: {{nome_dispositivo}}\nLocalização: {{localizacao}} ({{ip}})\nQuando: {{horario_acesso}}\n\nSe foi você, está tudo certo. Se não reconhece, encerre as sessões e troque a senha agora.`
- CTA: `Não fui eu`

**EN**
- Subject: `New sign-in on your Aira account`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `New sign-in detected`
- Body: `We just detected a sign-in on your account.\n\nDevice: {{nome_dispositivo}}\nLocation: {{localizacao}} ({{ip}})\nWhen: {{horario_acesso}}\n\nIf this was you, you're good. If not, end all sessions and change your password now.`
- CTA: `This wasn't me`

**ES**
- Subject: `Nuevo acceso a tu cuenta de Aira`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Nuevo acceso detectado`
- Body: `Detectamos un inicio de sesión en tu cuenta hace un momento.\n\nDispositivo: {{nome_dispositivo}}\nUbicación: {{localizacao}} ({{ip}})\nCuándo: {{horario_acesso}}\n\nSi fuiste tú, todo bien. Si no, cierra las sesiones y cambia tu contraseña ahora.`
- CTA: `No fui yo`

---

### 2.6 Conta bloqueada após tentativas excessivas

- **Trigger:** 5 tentativas falhas consecutivas em 10 min.
- **Perfis:** `admin`, `user`
- **Variáveis:** `nome_destinatario`, `link_acesso` (desbloqueio = redefinir senha)

**PT-BR**
- Subject: `Sua conta da Aira foi bloqueada por segurança`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Conta temporariamente bloqueada`
- Body: `Detectamos várias tentativas de login sem sucesso e bloqueamos a conta por precaução. Pra desbloquear, redefina sua senha pelo botão abaixo.`
- CTA: `Redefinir senha`

**EN**
- Subject: `Your Aira account was locked for security`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Account temporarily locked`
- Body: `We saw several failed sign-in attempts and locked the account as a precaution. To unlock, reset your password using the button below.`
- CTA: `Reset password`

**ES**
- Subject: `Tu cuenta de Aira se bloqueó por seguridad`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Cuenta bloqueada temporalmente`
- Body: `Detectamos varios intentos de inicio de sesión fallidos y bloqueamos la cuenta por precaución. Para desbloquear, restablece tu contraseña con el botón de abajo.`
- CTA: `Restablecer contraseña`

---

### 2.7 2FA ativado / desativado

- **Trigger:** mudança no estado de 2FA.
- **Perfis:** `admin`, `user`
- **IDs no sistema:** split — `auth.2fa.enabled` (ativado) e `auth.2fa.disabled` (desativado).
- **Variáveis:** `nome_destinatario`, `horario_acesso`
- **Notas:** tom mais firme quando desativado.

**PT-BR — ativado**
- Subject: `Verificação em duas etapas ativada`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `2FA ativado`
- Body: `Você ativou a verificação em duas etapas em {{horario_acesso}}. A partir de agora, vamos pedir um código adicional a cada login. Guarde seus códigos de recuperação em um lugar seguro.`
- CTA: `Ver códigos de recuperação`

**PT-BR — desativado**
- Subject: `Verificação em duas etapas desativada`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `2FA desativado`
- Body: `A verificação em duas etapas foi desativada em {{horario_acesso}}. Sua conta agora depende só da senha. Se não foi você, reative agora.`
- CTA: `Reativar 2FA`

**EN — enabled**
- Subject: `Two-factor authentication enabled`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `2FA is on`
- Body: `You enabled two-factor authentication on {{horario_acesso}}. From now on, we'll ask for an extra code at every sign-in. Keep your recovery codes somewhere safe.`
- CTA: `View recovery codes`

**EN — disabled**
- Subject: `Two-factor authentication disabled`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `2FA is off`
- Body: `Two-factor authentication was turned off on {{horario_acesso}}. Your account now relies on the password alone. If this wasn't you, turn it back on now.`
- CTA: `Re-enable 2FA`

**ES — activado**
- Subject: `Verificación en dos pasos activada`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `2FA activado`
- Body: `Activaste la verificación en dos pasos el {{horario_acesso}}. A partir de ahora vamos a pedir un código extra en cada inicio de sesión. Guarda tus códigos de recuperación en un lugar seguro.`
- CTA: `Ver códigos de recuperación`

**ES — desactivado**
- Subject: `Verificación en dos pasos desactivada`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `2FA desactivado`
- Body: `La verificación en dos pasos se desactivó el {{horario_acesso}}. Tu cuenta ahora depende solo de la contraseña. Si no fuiste tú, reactívala ahora.`
- CTA: `Reactivar 2FA`

---

## Categoria 3 — Billing e assinatura

> **Nota geral:** todos os e-mails desta categoria são **destinados ao perfil `admin`** do tenant cliente (responsável financeiro). `user` e `mjv-member` não recebem.

### 3.1 Conta em atraso — 1ª notificação (D+1)

- **Trigger:** fatura vencida há 1 dia. Tom: amistoso, supondo esquecimento.
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `valor`, `moeda`, `vencimento`, `link_acesso`

**PT-BR**
- Subject: `Sua fatura da Aira venceu ontem`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Sua fatura está em aberto`
- Body: `Notamos que a fatura da {{nome_cliente}} no valor de {{moeda}} {{valor}}, com vencimento em {{vencimento}}, ainda não foi paga. Para evitar interrupção, regularize agora pelo painel de cobrança.`
- CTA: `Pagar fatura`

**EN**
- Subject: `Your Aira invoice is past due`
- Greeting: `Hi {{nome_admin}}`
- Title: `Your invoice is overdue`
- Body: `We noticed the invoice for {{nome_cliente}} of {{moeda}} {{valor}}, due on {{vencimento}}, hasn't been paid yet. Settle it now from the billing panel to avoid any interruption.`
- CTA: `Pay invoice`

**ES**
- Subject: `Tu factura de Aira está vencida`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Tu factura está pendiente`
- Body: `Detectamos que la factura de {{nome_cliente}} por {{moeda}} {{valor}}, con vencimiento el {{vencimento}}, aún no se pagó. Para evitar interrupciones, regulariza ahora desde el panel de cobranza.`
- CTA: `Pagar factura`

---

### 3.2 Conta em atraso — 2ª notificação (D+7)

- **Trigger:** fatura vencida há 7 dias. Tom: mais firme, com prazo claro.
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `valor`, `moeda`, `vencimento`, `link_acesso`, `data_expiracao` (= D+14, suspensão)

**PT-BR**
- Subject: `Fatura da Aira em atraso há 7 dias`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Sua fatura segue em aberto`
- Body: `A fatura da {{nome_cliente}} de {{moeda}} {{valor}} venceu em {{vencimento}} e está em aberto há 7 dias. Se o pagamento não for confirmado até {{data_expiracao}}, o acesso ao espaço será suspenso.`
- CTA: `Pagar fatura`

**EN**
- Subject: `Aira invoice 7 days past due`
- Greeting: `Hi {{nome_admin}}`
- Title: `Your invoice is still open`
- Body: `The invoice for {{nome_cliente}} of {{moeda}} {{valor}} was due on {{vencimento}} and has been open for 7 days. If payment isn't confirmed by {{data_expiracao}}, workspace access will be suspended.`
- CTA: `Pay invoice`

**ES**
- Subject: `Factura de Aira vencida hace 7 días`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Tu factura sigue pendiente`
- Body: `La factura de {{nome_cliente}} por {{moeda}} {{valor}} venció el {{vencimento}} y lleva 7 días abierta. Si el pago no se confirma hasta {{data_expiracao}}, el acceso al espacio se suspenderá.`
- CTA: `Pagar factura`

---

### 3.3 Conta em atraso — última notificação (D+14)

- **Trigger:** fatura vencida há 14 dias; suspensão programada para 24-72h.
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `valor`, `moeda`, `vencimento`, `link_acesso`, `data_expiracao`

**PT-BR**
- Subject: `Último aviso: acesso será suspenso em 48h`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Acesso será suspenso`
- Body: `A fatura da {{nome_cliente}} de {{moeda}} {{valor}} segue em aberto desde {{vencimento}}. Se o pagamento não for confirmado até {{data_expiracao}}, o acesso ao espaço será suspenso e os dados ficarão temporariamente indisponíveis até a regularização.`
- CTA: `Regularizar agora`

**EN**
- Subject: `Final notice: access will be suspended in 48h`
- Greeting: `Hi {{nome_admin}}`
- Title: `Access will be suspended`
- Body: `The invoice for {{nome_cliente}} of {{moeda}} {{valor}} has been open since {{vencimento}}. If payment isn't confirmed by {{data_expiracao}}, workspace access will be suspended and data will be temporarily unavailable until you settle it.`
- CTA: `Settle now`

**ES**
- Subject: `Último aviso: el acceso se suspenderá en 48h`
- Greeting: `Hola, {{nome_admin}}`
- Title: `El acceso se suspenderá`
- Body: `La factura de {{nome_cliente}} por {{moeda}} {{valor}} sigue abierta desde {{vencimento}}. Si el pago no se confirma hasta {{data_expiracao}}, el acceso al espacio se suspenderá y los datos quedarán temporalmente no disponibles hasta regularizar.`
- CTA: `Regularizar ahora`

---

### 3.4 Conta suspensa por inadimplência

- **Trigger:** acesso efetivamente suspenso após D+14.
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `valor`, `moeda`, `link_acesso`

**PT-BR**
- Subject: `Acesso da {{nome_cliente}} suspenso`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Acesso suspenso`
- Body: `O acesso da {{nome_cliente}} à Aira foi suspenso por falta de pagamento. Os dados continuam preservados — assim que a fatura de {{moeda}} {{valor}} for paga, o acesso é reativado em até 1 hora.`
- CTA: `Pagar fatura`

**EN**
- Subject: `{{nome_cliente}} access suspended`
- Greeting: `Hi {{nome_admin}}`
- Title: `Access suspended`
- Body: `{{nome_cliente}}'s access to Aira was suspended due to missed payment. Your data is preserved — once the invoice of {{moeda}} {{valor}} is paid, access is restored within 1 hour.`
- CTA: `Pay invoice`

**ES**
- Subject: `Acceso de {{nome_cliente}} suspendido`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Acceso suspendido`
- Body: `El acceso de {{nome_cliente}} a Aira se suspendió por falta de pago. Los datos siguen preservados — apenas se pague la factura de {{moeda}} {{valor}}, el acceso se restablece en hasta 1 hora.`
- CTA: `Pagar factura`

---

### 3.5 Pagamento confirmado (recibo)

- **Trigger:** pagamento liquidado com sucesso.
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `valor`, `moeda`, `plano`, `link_acesso` (recibo/NF)

**PT-BR**
- Subject: `Pagamento confirmado — {{moeda}} {{valor}}`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Recebemos seu pagamento`
- Body: `Confirmamos o pagamento de {{moeda}} {{valor}} referente ao plano {{plano}} da {{nome_cliente}}. Sua nota fiscal já está disponível pra download.`
- CTA: `Baixar nota fiscal`

**EN**
- Subject: `Payment confirmed — {{moeda}} {{valor}}`
- Greeting: `Hi {{nome_admin}}`
- Title: `We got your payment`
- Body: `Your payment of {{moeda}} {{valor}} for the {{plano}} plan on {{nome_cliente}} is confirmed. Your receipt is ready to download.`
- CTA: `Download receipt`

**ES**
- Subject: `Pago confirmado — {{moeda}} {{valor}}`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Recibimos tu pago`
- Body: `Confirmamos el pago de {{moeda}} {{valor}} del plan {{plano}} de {{nome_cliente}}. Tu factura ya está disponible para descargar.`
- CTA: `Descargar factura`

---

### 3.6 Pagamento falhou

- **Trigger:** tentativa de cobrança recusada (cartão expirado, sem fundos, fraude).
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `valor`, `moeda`, `ultimos_4_cartao`, `link_acesso`

**PT-BR**
- Subject: `Não conseguimos processar seu pagamento`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Pagamento recusado`
- Body: `A cobrança de {{moeda}} {{valor}} no cartão final {{ultimos_4_cartao}} foi recusada. Vamos tentar de novo em 48h. Pra evitar interrupção, atualize a forma de pagamento agora.`
- CTA: `Atualizar pagamento`

**EN**
- Subject: `We couldn't process your payment`
- Greeting: `Hi {{nome_admin}}`
- Title: `Payment declined`
- Body: `The {{moeda}} {{valor}} charge on card ending in {{ultimos_4_cartao}} was declined. We'll retry in 48h. To avoid interruption, update your payment method now.`
- CTA: `Update payment`

**ES**
- Subject: `No pudimos procesar tu pago`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Pago rechazado`
- Body: `El cobro de {{moeda}} {{valor}} en la tarjeta terminada en {{ultimos_4_cartao}} fue rechazado. Vamos a reintentar en 48h. Para evitar interrupciones, actualiza el método de pago ahora.`
- CTA: `Actualizar pago`

---

### 3.7 Cartão expirando em 30 dias

- **Trigger:** cartão expira em ~30 dias e é o método principal.
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `ultimos_4_cartao`, `data_expiracao`, `link_acesso`

**PT-BR**
- Subject: `Seu cartão expira em breve`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Cartão prestes a expirar`
- Body: `O cartão final {{ultimos_4_cartao}} expira em {{data_expiracao}}. Atualize agora pra manter o pagamento automático e evitar suspensão.`
- CTA: `Atualizar cartão`

**EN**
- Subject: `Your card expires soon`
- Greeting: `Hi {{nome_admin}}`
- Title: `Card about to expire`
- Body: `The card ending in {{ultimos_4_cartao}} expires on {{data_expiracao}}. Update it now to keep auto-pay running and avoid suspension.`
- CTA: `Update card`

**ES**
- Subject: `Tu tarjeta vence pronto`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Tarjeta por vencer`
- Body: `La tarjeta terminada en {{ultimos_4_cartao}} vence el {{data_expiracao}}. Actualízala ahora para mantener el pago automático y evitar la suspensión.`
- CTA: `Actualizar tarjeta`

---

### 3.8 Trial terminando — D-7

- **Trigger:** trial termina em 7 dias.
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `dias_restantes` (=7), `data_expiracao`, `link_acesso`

**PT-BR**
- Subject: `Seu trial da Aira termina em 7 dias`
- Greeting: `Olá, {{nome_admin}}`
- Title: `7 dias até o fim do trial`
- Body: `Seu período de teste da {{nome_cliente}} termina em {{data_expiracao}}. Pra continuar usando sem interrupção, escolha um plano agora — leva menos de um minuto.`
- CTA: `Ver planos`

**EN**
- Subject: `Your Aira trial ends in 7 days`
- Greeting: `Hi {{nome_admin}}`
- Title: `7 days left in your trial`
- Body: `Your trial for {{nome_cliente}} ends on {{data_expiracao}}. To keep going without interruption, pick a plan now — takes less than a minute.`
- CTA: `See plans`

**ES**
- Subject: `Tu trial de Aira termina en 7 días`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Quedan 7 días de trial`
- Body: `Tu período de prueba de {{nome_cliente}} termina el {{data_expiracao}}. Para seguir usando sin interrupciones, elige un plan ahora — toma menos de un minuto.`
- CTA: `Ver planes`

---

### 3.9 Trial terminando — D-3

- **Trigger:** trial termina em 3 dias. Tom: mais direto.

**PT-BR**
- Subject: `Faltam 3 dias do seu trial`
- Greeting: `Olá, {{nome_admin}}`
- Title: `3 dias até o fim do trial`
- Body: `Seu trial da {{nome_cliente}} termina em {{data_expiracao}}. Depois disso, o acesso fica limitado até a contratação de um plano. Escolha agora pra não perder o ritmo.`
- CTA: `Ver planos`

**EN**
- Subject: `3 days left in your trial`
- Greeting: `Hi {{nome_admin}}`
- Title: `3 days until trial ends`
- Body: `Your trial for {{nome_cliente}} ends on {{data_expiracao}}. After that, access is limited until you pick a plan. Choose one now so you don't lose momentum.`
- CTA: `See plans`

**ES**
- Subject: `Quedan 3 días de tu trial`
- Greeting: `Hola, {{nome_admin}}`
- Title: `3 días hasta el fin del trial`
- Body: `Tu trial de {{nome_cliente}} termina el {{data_expiracao}}. Después de eso, el acceso queda limitado hasta contratar un plan. Elige ahora para no perder el ritmo.`
- CTA: `Ver planes`

---

### 3.10 Trial terminando — D-1

- **Trigger:** último dia do trial.

**PT-BR**
- Subject: `Último dia do seu trial`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Hoje é o último dia`
- Body: `Seu trial da {{nome_cliente}} termina amanhã. Se quiser manter pesquisas, personas e radar ativos, contrate um plano hoje.`
- CTA: `Contratar agora`

**EN**
- Subject: `Last day of your trial`
- Greeting: `Hi {{nome_admin}}`
- Title: `Today is the last day`
- Body: `Your trial for {{nome_cliente}} ends tomorrow. To keep studies, personas, and the radar active, pick a plan today.`
- CTA: `Subscribe now`

**ES**
- Subject: `Último día de tu trial`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Hoy es el último día`
- Body: `Tu trial de {{nome_cliente}} termina mañana. Para mantener estudios, personas y radar activos, contrata un plan hoy.`
- CTA: `Contratar ahora`

---

### 3.11 Trial expirou

- **Trigger:** trial encerrado, acesso entra em modo limitado.

**PT-BR**
- Subject: `Seu trial terminou`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Trial encerrado`
- Body: `O trial da {{nome_cliente}} terminou. O espaço continua acessível em modo de leitura — para retomar pesquisas e geração de personas, contrate um plano. Seus dados estão preservados.`
- CTA: `Contratar plano`

**EN**
- Subject: `Your trial has ended`
- Greeting: `Hi {{nome_admin}}`
- Title: `Trial ended`
- Body: `The trial for {{nome_cliente}} has ended. The workspace is still accessible in read-only mode — to resume studies and persona generation, pick a plan. Your data is preserved.`
- CTA: `Choose plan`

**ES**
- Subject: `Tu trial terminó`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Trial finalizado`
- Body: `El trial de {{nome_cliente}} terminó. El espacio sigue accesible en modo lectura — para retomar estudios y generación de personas, contrata un plan. Tus datos están preservados.`
- CTA: `Contratar plan`

---

### 3.12 Plano alterado

- **Trigger:** upgrade ou downgrade efetivado.
- **Perfis:** `admin`
- **IDs no sistema:** split — `billing.plan.upgraded` e `billing.plan.downgraded`.
- **Variáveis:** `nome_admin`, `nome_cliente`, `plano` (novo), `link_acesso`

**PT-BR — upgrade**
- Subject: `Plano da {{nome_cliente}} atualizado para {{plano}}`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Novo plano ativo`
- Body: `O plano da {{nome_cliente}} foi atualizado para {{plano}}. Os novos limites e recursos já estão disponíveis no painel.`
- CTA: `Ver plano`

**PT-BR — downgrade**
- Subject: `Plano da {{nome_cliente}} alterado para {{plano}}`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Plano atualizado`
- Body: `O plano da {{nome_cliente}} passou para {{plano}}. As mudanças entram em vigor no próximo ciclo de cobrança. Revise os limites pra garantir que o uso atual cabe no novo plano.`
- CTA: `Ver detalhes`

**EN — upgrade**
- Subject: `{{nome_cliente}} plan upgraded to {{plano}}`
- Greeting: `Hi {{nome_admin}}`
- Title: `New plan is active`
- Body: `{{nome_cliente}}'s plan was upgraded to {{plano}}. The new limits and features are already available in the dashboard.`
- CTA: `View plan`

**EN — downgrade**
- Subject: `{{nome_cliente}} plan changed to {{plano}}`
- Greeting: `Hi {{nome_admin}}`
- Title: `Plan updated`
- Body: `{{nome_cliente}}'s plan switched to {{plano}}. Changes take effect on the next billing cycle. Review the limits to make sure your current usage fits the new plan.`
- CTA: `View details`

**ES — upgrade**
- Subject: `Plan de {{nome_cliente}} actualizado a {{plano}}`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Nuevo plan activo`
- Body: `El plan de {{nome_cliente}} se actualizó a {{plano}}. Los nuevos límites y recursos ya están disponibles en el panel.`
- CTA: `Ver plan`

**ES — downgrade**
- Subject: `Plan de {{nome_cliente}} cambiado a {{plano}}`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Plan actualizado`
- Body: `El plan de {{nome_cliente}} pasó a {{plano}}. Los cambios entran en vigor en el próximo ciclo de cobranza. Revisa los límites para asegurarte de que el uso actual cabe en el nuevo plan.`
- CTA: `Ver detalles`

---

### 3.13 Renovação agendada (aviso D-7)

- **Trigger:** 7 dias antes da renovação automática.
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `plano`, `valor`, `moeda`, `data_expiracao` (= próxima cobrança), `ultimos_4_cartao`, `link_acesso`

**PT-BR**
- Subject: `Renovação automática em 7 dias`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Renovação programada`
- Body: `Em {{data_expiracao}} vamos cobrar {{moeda}} {{valor}} no cartão final {{ultimos_4_cartao}} para renovar o plano {{plano}} da {{nome_cliente}}. Se quiser ajustar plano ou método de pagamento, faça antes dessa data.`
- CTA: `Gerenciar assinatura`

**EN**
- Subject: `Auto-renewal in 7 days`
- Greeting: `Hi {{nome_admin}}`
- Title: `Renewal scheduled`
- Body: `On {{data_expiracao}} we'll charge {{moeda}} {{valor}} to the card ending in {{ultimos_4_cartao}} to renew the {{plano}} plan for {{nome_cliente}}. If you want to change plan or payment method, do it before that date.`
- CTA: `Manage subscription`

**ES**
- Subject: `Renovación automática en 7 días`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Renovación programada`
- Body: `El {{data_expiracao}} cobraremos {{moeda}} {{valor}} en la tarjeta terminada en {{ultimos_4_cartao}} para renovar el plan {{plano}} de {{nome_cliente}}. Si quieres ajustar el plan o el método de pago, hazlo antes de esa fecha.`
- CTA: `Gestionar suscripción`

---

### 3.14 Conta reativada após pagamento

- **Trigger:** pagamento confirmado em conta previamente suspensa.
- **Perfis:** `admin`
- **Variáveis:** `nome_admin`, `nome_cliente`, `link_acesso`

**PT-BR**
- Subject: `Acesso da {{nome_cliente}} reativado`
- Greeting: `Olá, {{nome_admin}}`
- Title: `Bem-vindo(a) de volta`
- Body: `Recebemos seu pagamento e o acesso da {{nome_cliente}} à Aira foi reativado. Pesquisas, personas e o radar voltam a ficar disponíveis em poucos minutos.`
- CTA: `Voltar ao painel`

**EN**
- Subject: `{{nome_cliente}} access restored`
- Greeting: `Hi {{nome_admin}}`
- Title: `Welcome back`
- Body: `We got your payment and {{nome_cliente}}'s access to Aira is restored. Studies, personas, and the radar will be back online in a few minutes.`
- CTA: `Back to dashboard`

**ES**
- Subject: `Acceso de {{nome_cliente}} reactivado`
- Greeting: `Hola, {{nome_admin}}`
- Title: `Bienvenido/a de vuelta`
- Body: `Recibimos tu pago y el acceso de {{nome_cliente}} a Aira se reactivó. Estudios, personas y el radar vuelven a estar disponibles en unos minutos.`
- CTA: `Volver al panel`

---

## Categoria 4 — Permissões e ciclo de vida do usuário

### 4.1 Você foi promovido(a) a admin

- **Trigger:** admin existente promove um `user` a `admin`.
- **Perfis (destinatário):** `user` → agora `admin`
- **Variáveis:** `nome_destinatario`, `nome_admin` (quem promoveu), `nome_cliente`, `link_acesso`
- **Notas:** não se aplica a `mjv-member` (que já é interno) nem ao `admin` (que já é).

**PT-BR**
- Subject: `Você agora é admin da {{nome_cliente}}`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Suas permissões mudaram`
- Body: `{{nome_admin}} promoveu você a admin da {{nome_cliente}} na Aira. A partir de agora você pode convidar membros, configurar pilares e gerenciar a conta. Use com responsabilidade.`
- CTA: `Ver painel de admin`

**EN**
- Subject: `You're now an admin on {{nome_cliente}}`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Your permissions changed`
- Body: `{{nome_admin}} promoted you to admin on {{nome_cliente}} in Aira. You can now invite members, set up pillars, and manage the account. Use it wisely.`
- CTA: `Open admin panel`

**ES**
- Subject: `Ahora eres admin de {{nome_cliente}}`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Tus permisos cambiaron`
- Body: `{{nome_admin}} te promovió a admin de {{nome_cliente}} en Aira. A partir de ahora puedes invitar miembros, configurar pilares y gestionar la cuenta. Úsalo con responsabilidad.`
- CTA: `Abrir panel de admin`

---

### 4.2 Conta de usuário reativada

- **Trigger:** admin reativa um usuário previamente desativado (`status: inactive → active`). Origem da ação: customer-admin reativando customer-* no próprio tenant, ou mjv-admin reativando customer-* (drill-in) ou mjv-member (Internos).
- **Perfis (destinatário):** `customer-admin`, `customer-member` (variante cliente) e `mjv-member` (variante MJV).
- **IDs no sistema:** split por contexto — `permissions.account.reactivated` (cliente) e `permissions.account.reactivated.mjv_member` (MJV interno).
- **Variáveis:** `nome_destinatario`, `nome_admin`, `nome_cliente` (cliente apenas), `link_acesso`.
- **Notas:**
  - Desativar **não** dispara e-mail — é uma ação reversível e silenciosa.
  - Reativar dispara o e-mail abaixo informando que as permissões anteriores voltam a valer.
  - mjv-member não recebe `nome_cliente` (acesso é à plataforma como time MJV, não a um cliente específico).
  - CTA da variante MJV leva ao login Google (SSO); cliente leva ao painel autenticado.

**PT-BR — cliente (`permissions.account.reactivated`)**
- Subject: `Seu acesso à {{nome_cliente}} foi reativado`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Acesso reativado`
- Body: `{{nome_admin}} reativou seu acesso à {{nome_cliente}} na Aira. Suas permissões anteriores voltam a valer e você já pode entrar pelo painel.`
- CTA: `Voltar ao painel`

**PT-BR — MJV (`permissions.account.reactivated.mjv_member`)**
- Subject: `Seu acesso MJV à Aira foi reativado`
- Greeting: `Olá, {{nome_destinatario}}`
- Title: `Acesso reativado`
- Body: `{{nome_admin}} reativou seu acesso MJV à Aira. Você já pode entrar com sua conta @mjv.com.br e voltar aos clientes do seu escopo.`
- CTA: `Entrar com Google`

**EN — cliente**
- Subject: `Your access to {{nome_cliente}} is back`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Access restored`
- Body: `{{nome_admin}} restored your access to {{nome_cliente}} on Aira. Your previous permissions are back and you can sign in from the dashboard.`
- CTA: `Back to dashboard`

**EN — MJV**
- Subject: `Your MJV access to Aira is back`
- Greeting: `Hi {{nome_destinatario}}`
- Title: `Access restored`
- Body: `{{nome_admin}} restored your MJV access to Aira. You can sign in with your @mjv.com.br account and get back to the clients in your scope.`
- CTA: `Sign in with Google`

**ES — cliente**
- Subject: `Tu acceso a {{nome_cliente}} se reactivó`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Acceso reactivado`
- Body: `{{nome_admin}} reactivó tu acceso a {{nome_cliente}} en Aira. Tus permisos anteriores vuelven a estar activos y ya puedes entrar desde el panel.`
- CTA: `Volver al panel`

**ES — MJV**
- Subject: `Tu acceso MJV a Aira se reactivó`
- Greeting: `Hola, {{nome_destinatario}}`
- Title: `Acceso reactivado`
- Body: `{{nome_admin}} reactivó tu acceso MJV a Aira. Ya puedes entrar con tu cuenta @mjv.com.br y volver a los clientes de tu alcance.`
- CTA: `Entrar con Google`

---

## Anexo — Convenção de IDs no sistema

A partir da v1.1, scenarioIds seguem `domain.entity.action[.qualifier]` (kebab-case onde houver compostos). Section IDs em inglês (`notifications`, `security`, `billing`); labels de UI continuam em PT-BR. Convenção alinha com Postmark/Resend/Stripe events e permite adicionar cenários sem renumeração.

### Mapeamento espec → implementação

| Spec (este doc) | scenarioId | Section |
|---|---|---|
| 1.1 Convite admin | `onboarding.invite.admin` | template |
| 1.2 Convite user | `onboarding.invite.user` | template |
| 1.3 Convite mjv-member | `onboarding.invite.mjv-member` | template |
| 1.4 Lembrete (cliente) | `onboarding.reminder.password` | notifications |
| 1.4 Lembrete (SSO) | `onboarding.reminder.sso` | notifications |
| 1.5 Revogado (cliente) | `onboarding.invite.revoked` | notifications |
| 1.5 Revogado (SSO) | `onboarding.invite.revoked-sso` | notifications |
| 1.6 Onboarding completo | `onboarding.invite.accepted` | notifications |
| 4.1 Promoção a admin | `permissions.admin.promoted` | notifications |
| 4.2 Conta reativada (cliente) | `permissions.account.reactivated` | notifications |
| 4.2 Conta reativada (MJV) | `permissions.account.reactivated.mjv_member` | notifications |
| 2.1 Esqueci minha senha | `auth.password.reset` | security |
| 2.2 Senha alterada | `auth.password.changed` | security |
| 2.3 Senha temp expirando | `auth.password.temp-expiring` | security |
| 2.4 Verificação de e-mail | `auth.email.verify` | security |
| 2.5 Login suspeito | `auth.session.suspicious-login` | security |
| 2.6 Conta bloqueada | `auth.account.locked` | security |
| 2.7 2FA ativado | `auth.2fa.enabled` | security |
| 2.7 2FA desativado | `auth.2fa.disabled` | security |
| 3.1 Atraso D+1 | `billing.invoice.overdue.d1` | billing |
| 3.2 Atraso D+7 | `billing.invoice.overdue.d7` | billing |
| 3.3 Atraso D+14 | `billing.invoice.overdue.d14` | billing |
| 3.4 Conta suspensa | `billing.account.suspended` | billing |
| 3.5 Pagamento confirmado | `billing.payment.confirmed` | billing |
| 3.6 Pagamento falhou | `billing.payment.failed` | billing |
| 3.7 Cartão expirando | `billing.card.expiring` | billing |
| 3.8 Trial D-7 | `billing.trial.d-7` | billing |
| 3.9 Trial D-3 | `billing.trial.d-3` | billing |
| 3.10 Trial D-1 | `billing.trial.d-1` | billing |
| 3.11 Trial expirou | `billing.trial.expired` | billing |
| 3.12 Plano upgrade | `billing.plan.upgraded` | billing |
| 3.12 Plano downgrade | `billing.plan.downgraded` | billing |
| 3.13 Renovação D-7 | `billing.subscription.renewal-scheduled` | billing |
| 3.14 Conta reativada | `billing.account.reactivated` | billing |

### Cenários custom

Criados pelo admin via UI ("Criar novo"). ID gerado automaticamente do label (slug + sufixo numérico em colisão, ex: `aviso-fatura`, `aviso-fatura-2`). Não exposto na UI — admin pensa em "nome do cenário".

Recomendação para BE quando integrar: aceitar tanto IDs do catálogo (acima) quanto custom (regex `[a-z0-9._-]+`, máx 32 chars).

## Anexo — Mapa rápido (para implementação)

### Cobertura por perfil

| # | Cenário | admin | user | mjv-member |
|---|---|:---:|:---:|:---:|
| 1.1 | Convite admin (initial) | ★ | — | — |
| 1.2 | Convite user (initial) | — | ★ | — |
| 1.3 | Convite mjv-member (initial, SSO) | — | — | ★ |
| 1.4 | Lembrete de convite | ★ | ★ | ★ |
| 1.5 | Convite revogado | ★ | ★ | ★ |
| 1.6 | Convidado completou onboarding | ★ | — | ★ |
| 2.1 | Esqueci minha senha | ★ | ★ | — |
| 2.2 | Senha alterada | ★ | ★ | — |
| 2.3 | Senha temp expirando | ★ | ★ | — |
| 2.4 | Verificação de novo e-mail | ★ | ★ | ★ |
| 2.5 | Login suspeito | ★ | ★ | ★ |
| 2.6 | Conta bloqueada | ★ | ★ | — |
| 2.7 | 2FA ativado/desativado | ★ | ★ | — |
| 3.1–3.14 | Billing | ★ | — | — |
| 4.1 | Promoção a admin | — | ★ | — |
| 4.2 | Conta reativada | ★ | ★ | ★ |

### Próximos passos para o backend

> O admin "Envios de e-mail" hoje cobre **todos** os cenários (1.1+) via duas tabs: "Template de convite" (cenários 1.1/1.2/1.3 com preview HTML editorial) e "E-mails de sistema" (1.4+ com editor Tiptap por categoria). Os itens abaixo são pra integrar com backend real.

1. Substituir storage local (`localStorage` em `aira:invite-template:v5`, `aira:email-messages:v4`, `aira:email-scenarios-overlay:v1`) por endpoints REST:
   - `GET/POST /admin/email-scenarios` — catálogo (lista + criar custom).
   - `DELETE /admin/email-scenarios/:id` — remoção (soft pra estáticos, hard pra custom).
   - `PATCH /admin/email-scenarios/:id { paused }` — pausar/reativar.
   - `GET/PUT /admin/email-messages?scenario=X&locale=Y` — mensagem editada (`subject`, `body_html`, `cta_label`).
   - `DELETE /admin/email-messages/:scenario/:locale` — reset (volta pra default).
2. Tabela de tradução por `scenario_id` × `locale` (PT-BR / EN / ES). PT-BR é master; EN/ES seguem.
3. Estender catálogo de variáveis (ver `EmailVariablesPanel.tsx`) com novas conforme cenários ganham campos próprios.
4. Worker de envio respeita preferência de idioma do destinatário (fallback PT-BR) e ignora cenários `paused=true`.
5. Cenários custom criados via UI precisam de validação server-side de `id` (formato `[a-z0-9._-]+`, único globalmente).

---

## Comportamento do admin "Envios de e-mail"

> **Local:** `/settings?tab=invite-template` (MJV-only). URL state: `?section=` (categoria), `?role=` (perfil filtrado), `?scenario=` (cenário selecionado) — todos persistem em refresh.

### Tab "Template de convite" (cenários 1.1 / 1.2 / 1.3)
- Editor com `HighlightedInput`/`HighlightedTextarea` (vars `{{...}}` destacadas).
- Profile tabs admin/user/MJV alteram greeting/title/body/cta_label entre versões.
- Preview HTML editorial à direita (gradient hero + ticket dashed da senha temp + CTA).
- Auto-save em localStorage (`aira:invite-template:v5`).
- Botão "Restaurar padrão".
- Lista de variáveis disponíveis (chips clicáveis pra copy).

### Tab "E-mails de sistema" (cenários 1.4+)
- Coluna esquerda: tabs de role (`admin` / `user` / `mjv-member`) filtram cenários por `applicableProfiles`. Categorias sem cenários aplicáveis ficam ocultas.
- Abaixo das tabs: accordions por categoria (`Notificações` / `Segurança` / `Cobrança`) com chevron à esquerda. Cada accordion lista os cenários aplicáveis.
- Por cenário: select (esquerda), pause toggle (centro, hover), remover (direita, hover).
  - **Pause** marca o cenário como inativo — não aparecerá em disparos. Visual: row atenuada + label `line-through`. Persistido em `aira:email-scenarios-overlay:v1`.
  - **Remover** abre confirmação destrutiva (`AlertDialog`). Cenários estáticos viram soft-deleted (somem da UI até reset do overlay); cenários custom são apagados de fato.
- Botão "Criar novo" dentro de cada accordion: abre modal com form (`label`, `id`, `trigger`, `applicableProfiles`). Cenário entra no overlay local e aparece com badge "custom".
- Coluna direita: `EmailScenarioEditor` — `HighlightedInput` no assunto, `MinimalTiptap` no corpo, `EmailVariablesPanel` com chips de globals + por contexto. **Save manual** (sem auto-save): botão `Salvar` (disabled quando draft = saved); `Restaurar padrão` (disabled quando não há override).
- Locale picker no `PageHeader` é transversal a todas as sub-tabs (afeta a chave `(scenario, locale)` da mensagem).

### Storage local (sandbox, sem backend)
- `aira:invite-template:v5` — copy do tab "Template de convite".
- `aira:email-messages:v4` — overrides por `(scenario, locale)` do tab "Sistema".
- `aira:email-scenarios-overlay:v1` — `paused[]`, `deleted[]`, `custom[]` do catálogo.
- `aira:email-locale` — locale atual.

---

> **Como manter este doc:** ao adicionar um cenário novo, siga a estrutura: `Trigger`, `Perfis`, `Variáveis`, depois os 3 blocos PT-BR/EN/ES com `Subject`, `Greeting`, `Title`, `Body`, `CTA`. Sempre passe pela skill `aira-ux-writing` antes de commitar copy.
