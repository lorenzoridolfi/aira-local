# Contexto — decisões do usuário (01/10/2026)

**D1 — Último admin ativo: o mjv-admin passa por cima da trava.**
Pode alterar role, desativar ou remover o único customer-admin ativo, com confirmação avisando que o cliente
fica sem admin. Para o customer-admin a trava RN-OAM-007 continua igual.

**D2 — ~~Consultor MJV não tem permissão para nada nesta tela.~~** *(1ª parte superada pela D4; a 2ª — mjv-member como ATOR — continua)*
Resposta literal: "consultor mjv nao tem permicao para nada". Lida de duas formas que se completam:
- a linha do consultor alocado no cliente não tem menu de ações (nem um endpoint novo para desfazer a atribuição);
- quem tem a role `mjv-member` não muta membro nem convite pela API (role, remover, convidar, reenviar, revogar) — hoje o piso `@Roles` da classe deixa.
  Feature-flags por membro continuam abertas a ele: foi exceção explícita de `settings-somente-mjv-admin` (30/09).
  O front dele já é somente leitura (`settings-somente-mjv-admin`).

**D3 — Confirmação só no caso do último admin.** *(default do agente, não perguntado — revisar)*
Membro comum segue o fluxo atual: role e desativar sem diálogo (desativar tem toast com "desfazer"), remover com diálogo.

**D4 — mjv-admin age sobre QUALQUER usuário listado, independente da role (01/10, 2ª rodada).**
Literal: "preciso ter a permissão de desativar, remover ou alterar role INDEPENDENTE da role do usuário associado ao tenant".
Para o consultor MJV alocado (escolha "Global + remover só do cliente"):
- **Alterar role** (mjv-member ↔ mjv-admin) e **Desativar/Reativar** atingem o usuário MJV em TODOS os clientes —
  rotas `/admin/members/internals/:id/*` que a tela Internos já usa; confirmação diz isso.
- **Remover** desfaz só a alocação a ESTE cliente — `DELETE /admin/customers/:id/mjv-members/:mjvUserId` (novo).
Desativar só-neste-cliente exigiria status na atribuição (migration) — descartado.
