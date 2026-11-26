# Password Reset — Specification

## Problem Statement

Usuários com conta email/senha não têm como recuperar o acesso se esquecerem a senha. A UI de recuperação (`ForgotPasswordView.tsx`) já existe com todos os estados visuais, mas os dois endpoints backend (`POST /auth/forgot-password` e `POST /auth/reset-password`) ainda não foram implementados, e a integração frontend está mockada com `setTimeout`.

## Goals

- [ ] Usuário consegue solicitar um link de redefinição de senha por e-mail
- [ ] Usuário consegue redefinir a senha através do link recebido, dentro do prazo de 30 minutos
- [ ] A operação é segura: não revela se o e-mail existe na base, tokens são de uso único

## Out of Scope

| Feature | Reason |
|---|---|
| Rate limiting no endpoint | Pode ser feito por infraestrutura (API Gateway/WAF) — fora do escopo da feature |
| Template HTML elaborado para o e-mail | Email transacional simples é suficiente para MVP |
| Usuários MJV (`@mjv`) | Autenticam exclusivamente via Google SSO; silenciosamente ignorados |
| Invalidar sessões ativas ao resetar senha | Keycloak revoga sessões por design ao trocar senha |

---

## User Stories

### P1: Solicitar link de redefinição ⭐ MVP

**User Story**: Como usuário com conta email/senha, quero solicitar um link de redefinição de senha, para que eu possa recuperar o acesso à minha conta.

**Why P1**: Sem isso, o usuário simplesmente não consegue recuperar a conta.

**Acceptance Criteria**:

1. WHEN usuário submete o formulário com qualquer e-mail válido THEN sistema SHALL retornar 204 (sem revelar se o e-mail existe)
2. WHEN o e-mail pertence a um usuário ativo não-MJV THEN sistema SHALL enviar e-mail via SES com link `<FRONTEND_URL>/forgot-password?token=<uuid>`
3. WHEN o e-mail pertence a um domínio `@mjv` THEN sistema SHALL retornar 204 sem enviar e-mail
4. WHEN o e-mail não existe na base THEN sistema SHALL retornar 204 sem enviar e-mail
5. WHEN o token é gerado THEN sistema SHALL armazená-lo no Redis com TTL de 30 minutos e marcação de "não usado"
6. WHEN o usuário já tem um token ativo THEN sistema SHALL gerar um novo token (substituindo o anterior no Redis)

**Independent Test**: Submeter email de usuário real → checar Redis pelo token → confirmar e-mail recebido com link correto.

---

### P1: Redefinir senha com token válido ⭐ MVP

**User Story**: Como usuário que recebeu o link de redefinição, quero definir uma nova senha, para que eu possa voltar a acessar a plataforma.

**Why P1**: Complemento obrigatório da story anterior — sem isso o fluxo não fecha.

**Acceptance Criteria**:

1. WHEN usuário submete nova senha com token válido e não-expirado THEN sistema SHALL atualizar a senha no Keycloak e retornar 204
2. WHEN token foi usado com sucesso THEN sistema SHALL marcá-lo como usado no Redis (não deletar — permite detectar reuso)
3. WHEN usuário tenta usar o mesmo token novamente THEN sistema SHALL retornar `TOKEN_USED` (422)
4. WHEN token está expirado (>30 min) THEN sistema SHALL retornar `TOKEN_EXPIRED` (422)
5. WHEN token não existe no Redis THEN sistema SHALL retornar `TOKEN_INVALID` (422)
6. WHEN senha não atende a política mínima (8 chars, 1 maiúscula, 1 dígito) THEN sistema SHALL retornar `PASSWORD_TOO_WEAK` (422)

**Independent Test**: Gerar token via endpoint de solicitação → usar no reset → confirmar login com nova senha funciona.

---

### P1: Integração frontend com os endpoints reais ⭐ MVP

**User Story**: Como usuário, quero que as telas de recuperação de senha se comportem corretamente com o backend real, para que a experiência visual já implementada funcione de ponta a ponta.

**Why P1**: O frontend está mockado — integrar é parte da entrega.

**Acceptance Criteria**:

1. WHEN `requestMutation` executa THEN frontend SHALL chamar `POST /auth/forgot-password` com `{ email }`
2. WHEN `resetMutation` executa THEN frontend SHALL chamar `POST /auth/reset-password` com `{ token: tokenParam, password }`
3. WHEN backend retorna `TOKEN_EXPIRED` THEN frontend SHALL navegar para `/forgot-password?token=expired`
4. WHEN backend retorna `TOKEN_USED` THEN frontend SHALL navegar para `/forgot-password?token=used`
5. WHEN backend retorna `TOKEN_INVALID` THEN frontend SHALL navegar para `/forgot-password?token=invalid`
6. WHEN backend retorna 204 no reset THEN frontend SHALL transitar para estado `reset_done`

**Independent Test**: Fluxo completo end-to-end: solicitar → abrir link → redefinir → login com nova senha.

---

## Edge Cases

- WHEN usuário envia e-mail com caracteres maliciosos THEN sistema SHALL rejeitar com 400 (validação de formato)
- WHEN Keycloak não encontra usuário por e-mail THEN sistema SHALL tratar silenciosamente (204, sem e-mail)
- WHEN SES falha no envio THEN sistema SHALL logar o erro mas NÃO retornar erro para o cliente (evitar enumeração)
- WHEN token UUID colide com token existente THEN sistema SHALL gerar novo UUID (improvável mas tratado)
- WHEN `tokenParam` é uma string qualquer mas não existe no Redis THEN backend retorna `TOKEN_INVALID` (422) e frontend navega para `?token=invalid`

---

## Requirement Traceability

| Requirement ID | Story | Phase | Status |
|---|---|---|---|
| PWDR-01 | P1: Solicitar link — retorno 204 sempre | Design | Pending |
| PWDR-02 | P1: Solicitar link — envio de e-mail via SES | Design | Pending |
| PWDR-03 | P1: Solicitar link — token UUID no Redis (TTL 30min) | Design | Pending |
| PWDR-04 | P1: Solicitar link — ignorar MJV silenciosamente | Design | Pending |
| PWDR-05 | P1: Redefinir senha — validar token (valid/expired/used/invalid) | Design | Pending |
| PWDR-06 | P1: Redefinir senha — atualizar senha no Keycloak | Design | Pending |
| PWDR-07 | P1: Redefinir senha — marcar token como usado | Design | Pending |
| PWDR-08 | P1: Redefinir senha — validar política de senha no backend | Design | Pending |
| PWDR-09 | P1: Frontend — integrar POST /auth/forgot-password | Design | Pending |
| PWDR-10 | P1: Frontend — integrar POST /auth/reset-password com token da URL | Design | Pending |
| PWDR-11 | P1: Frontend — mapear erros do backend para estados de UI | Design | Pending |

**Coverage:** 11 total, 0 mapeados para tasks, 11 não mapeados ⚠️

---

## Contratos de API

### POST /auth/forgot-password
```
Body:  { email: string }
200/204: sempre (não revela existência de conta)
400: email com formato inválido
```

### POST /auth/reset-password
```
Body:  { token: string, password: string }
204: senha redefinida com sucesso
422 TOKEN_EXPIRED: token expirado
422 TOKEN_USED: token já utilizado
422 TOKEN_INVALID: token não encontrado
422 PASSWORD_TOO_WEAK: senha não atende à política
```

### E-mail enviado (SES)
```
Para:    <email do usuário>
Assunto: Redefinição de senha — Aira
Link:    <FRONTEND_URL>/forgot-password?token=<uuid>
```

---

## Success Criteria

- [ ] Usuário consegue completar o fluxo completo (solicitar → redefinir → login) em menos de 2 minutos
- [ ] Nenhuma resposta de API revela se o e-mail está ou não cadastrado
- [ ] Tokens são invalidados após uso ou após 30 minutos
- [ ] Zero regressões nos fluxos de login (email/senha e Google SSO)
