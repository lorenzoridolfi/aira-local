# Roteiro de Homologação para o PO — Gerenciar Membros do Cliente (US-002)

**Feature:** Gerenciar Membros do Cliente · **Épico:** Administração de Membros do Cliente · **Onda:** 2
**Branch:** `feat/admin` · **Spec base:** `.specs/features/gerenciar-membros-cliente/spec.md`
**Público deste roteiro:** Product Owner (homologação funcional / aceite)

---

## 1. O que você vai homologar

Esta funcionalidade permite que **Admin MJV** e **Admin Cliente** gerenciem quem acessa a conta de um cliente:

| # | Capacidade | Regra | Critério de aceite |
|---|---|---|---|
| 1 | Listar membros de um cliente | — | GMC-US-01 |
| 2 | Convidar um ou mais membros (em lote) | RN-GMC-001, 003, 006, 009 | GMC-US-02 |
| 3 | Editar a role de um membro | RN-GMC-002, 005, 010 | GMC-US-03 |
| 4 | Remover um membro (soft delete) | RN-GMC-004, 007 | GMC-US-04 |
| 5 | Desabilitar e reabilitar um membro (**Admin MJV apenas**) | RN-GMC-008, 011 | GMC-US-05 |

---

## 2. Como este roteiro está organizado (leia antes de começar)

A homologação está dividida em duas partes, ambas **pela interface** (atualizado em 2026-05-29):

- **Parte A — entrada de membros:** listar e convidar membros.
- **Parte B — ações de gestão (Admin MJV):** editar role, remover (soft delete), desabilitar e reabilitar. Todas **persistem pela interface** agora — você valida clicando e recarregando a página para confirmar.

> Tudo é homologável clicando no produto. Apenas alguns casos de borda de controle de acesso (perfil inválido, cliente inexistente) podem precisar de apoio de um dev para validar via API.

---

## 3. Pré-requisitos

### Ambiente
- [ ] Aplicação web no ar (ex.: `http://localhost:5173`)
- [ ] API no ar (ex.: `http://localhost:3001`) com a migration `extend_user_invite_status...` aplicada
- [ ] Pelo menos **1 cliente cadastrado** para usar como alvo dos testes

### Acessos (perfis Keycloak)
Você precisará logar com perfis diferentes para validar as permissões:

| Perfil | Para quê |
|---|---|
| `mjv-admin` | Gerencia membros de qualquer cliente (todas as ações) |
| `customer-admin` | Gerencia membros da própria conta (com restrição de role) |
| `mjv-member` | Deve ter acesso somente leitura (sem ações) |

> Peça ao time que provisione um usuário de teste para cada perfil. O papel é determinado pelo login (token Keycloak); **não há troca de perfil dentro da aplicação**.

---

## 4. Parte A — Homologação pela interface

### Como chegar na tela de membros
1. Faça login como **`mjv-admin`**.
2. Vá em **Configurações**.
3. Na lateral, abra **Clientes** e selecione o cliente de teste (a URL fica `/settings?tenantId=<id-do-cliente>`).
4. O bloco de **membros do cliente** aparece na tela.

---

### HOM-A1 — Listar membros `[OBRIGATÓRIO]` · (GMC-US-01)

**Passos:** acesse a tela de membros do cliente conforme acima.

**Resultado esperado:**
- [ ] A lista exibe os membros **reais** do cliente (carregados da API, não dados de exemplo).
- [ ] Cada linha mostra: **nome**, **e-mail**, **último acesso** e **role** (ícone de coroa = admin, ícone de usuário = membro).
- [ ] Um membro recém-convidado aparece com o selo **"convite pendente"**.
- [ ] Um membro desabilitado aparece **esmaecido** (com selo **"inativo"**).
- [ ] Um membro removido **não aparece** na lista.
- [ ] Cliente sem membros: a lista aparece vazia, sem erro.

---

### HOM-A2 — Convidar um membro `[OBRIGATÓRIO]` · (GMC-US-02 · RN-GMC-009)

**Passos:**
1. Clique em **Convidar**.
2. No modal, digite o e-mail `joao.silva@homolog.com` e pressione **Enter**.
3. Preencha o nome `João Silva`.
4. Clique em **Convidar / Enviar convites**.

**Resultado esperado:**
- [ ] Aparece um **toast de sucesso** ("1 convite enviado").
- [ ] O modal fecha.
- [ ] A lista **atualiza automaticamente** e João Silva aparece com selo **"convite pendente"**.

---

### HOM-A3 — Convidar vários membros de uma vez `[OBRIGATÓRIO]` · (GMC-US-02 · RN-GMC-003/006)

**Passos:**
1. Clique em **Convidar**.
2. Cole ou digite dois e-mails: `maria.lima@homolog.com` e `ana.costa@homolog.com` (vírgula ou Enter separam).
3. Preencha os nomes correspondentes.
4. Envie.

**Resultado esperado:**
- [ ] Os **dois** convites são enviados (toast "2 convites enviados").
- [ ] Ambos aparecem na lista como **pendentes**.

---

### HOM-A4 — Validações do convite `[OBRIGATÓRIO]` · (RN-GMC-009)

**Cenário A — e-mail inválido:**
- [ ] Ao digitar `nao-e-email`, o modal mostra erro **"Email inválido"** e não permite convidar esse item.

**Cenário B — e-mail duplicado:**
- [ ] Convidar novamente `joao.silva@homolog.com` **não cria duplicata** (o sistema sinaliza que já existe e segue com os demais válidos).

**Cenário C — limite de assentos (se aplicável ao cliente):**
- [ ] Ao tentar convidar acima do limite de assentos, o modal sinaliza **"Excede o limite de assentos"**.

---

### HOM-A5 — Acesso somente leitura do mjv-member `[OBRIGATÓRIO]` · (Permissões)

**Passos:** Faça login como **`mjv-member`**, acesse um cliente do seu escopo.

**Resultado esperado:**
- [ ] Consegue **ver** a lista de membros.
- [ ] **Não** vê o botão "Convidar" nem o menu de ações (⋮) — somente leitura.

---

## 5. Parte B — Ações de gestão pela interface (Admin MJV)

> **Atualizado em 2026-05-29:** estas ações agora **persistem pela interface** (não são mais
> só via API). Acesse a tela de membros como **`mjv-admin`** e use o menu de ações (**⋮**) em cada
> linha. Após cada ação, **recarregue a página** para confirmar que a mudança ficou salva no banco.

### HOM-B1 — Editar role de membro `[OBRIGATÓRIO]` · (GMC-US-03 · RN-GMC-002/010)

**Passos:** no menu **⋮** do membro → **Alterar role**.

- [ ] A role do membro alterna (ex.: usuário ↔ admin) e o ícone (coroa/usuário) muda.
- [ ] Após **recarregar a página**, a nova role **permanece** (persistiu no banco).
- [ ] Editar role de um membro **inexistente** não é possível pela UI (caso de borda — validar via API se necessário).

### HOM-B2 — Remover membro (soft delete) `[OBRIGATÓRIO]` · (GMC-US-04 · RN-GMC-004/007)

**Passos:** no menu **⋮** do membro → **Remover**.

- [ ] O membro **some** da listagem (soft delete — não é exclusão definitiva).
- [ ] Após **recarregar a página**, ele **continua fora** da lista.

### HOM-B3 — Desabilitar e reabilitar membro `[OBRIGATÓRIO]` · (GMC-US-05 · RN-GMC-008/011)

> **Decisão 2026-05-29:** desabilitar/reabilitar são **exclusivos do Admin MJV**.

**Passos:** no menu **⋮** → **Desativar usuário** / depois **Reativar usuário**.

- [ ] Ao **desativar**, o membro aparece **esmaecido / "inativo"**; após recarregar, **continua inativo**.
- [ ] Ao **reativar**, o membro volta a **ativo**; após recarregar, **continua ativo**.
- [ ] Em caso de falha na API, a mudança na tela é **revertida** e aparece um aviso de erro.

### HOM-B4 — Controle de acesso geral `[OBRIGATÓRIO]` · (Permissões)

- [ ] Como **`mjv-member`**, a lista é somente leitura (sem menu ⋮) — HOM-A5.
- [ ] (Via API) Requisição **sem perfil válido** é bloqueada; cliente **inexistente** retorna **não encontrado**.
- [ ] (Via API) Desabilitar/reabilitar com perfil **diferente de `mjv-admin`** retorna **acesso negado**.

---

## 6. Limitações conhecidas (IMPORTANTE)

| Ponto | Situação | Impacto na homologação |
|---|---|---|
| **Membro convidado fica "pendente" e não loga** | A ativação/criação da conta Keycloak é responsabilidade do `api-auth` | **Fora de escopo desta onda** — não reprovar por isso |
| **RN-GMC-010 (Admin Cliente só atribui `mjv-member`)** | Regra conforme spec, mas possivelmente contraintuitiva | **Decisão de produto** — confirmar se é o esperado |
| **E-mail de reativação ainda não é disparado** | Por decisão de produto, reativar deve enviar e-mail (`permissions.account.reactivated`) e o toast já comunica isso — mas o disparo no backend é pendência de onda futura (camada de notificação/api-auth) | A reativação em si funciona/persiste; **não reprovar** por causa do e-mail. Só não confirmar "recebi o e-mail" nesta onda |

### Explicitamente fora de escopo (não homologar nesta onda)
- Exclusão definitiva de membro (hard delete)
- Redefinição de senha pelo admin
- Fluxo de aceitação de convite por e-mail / ativação no Keycloak
- Desabilitar/reabilitar pelo Admin Cliente (passou a ser exclusivo do Admin MJV)

---

## 7. Checklist de aprovação

| ID | Cenário | Via | Resultado | Observação |
|---|---|---|---|---|
| HOM-A1 | Listar membros (reais, status corretos) | UI | | |
| HOM-A2 | Convidar 1 membro — sucesso | UI | | |
| HOM-A3 | Convidar vários de uma vez | UI | | |
| HOM-A4 | Validações (inválido / duplicado / assentos) | UI | | |
| HOM-A5 | mjv-member somente leitura | UI | | |
| HOM-B1 | Editar role (persiste após reload) | UI | | |
| HOM-B2 | Remover (soft delete, persiste após reload) | UI | | |
| HOM-B3 | Desabilitar + reabilitar (persiste após reload) | UI | | |
| HOM-B4 | Controle de acesso (mjv-member read-only; disable/enable mjv-admin only) | UI + API | | |

**Gate de aprovação:** todos os itens `[OBRIGATÓRIO]` devem passar. As ações de gestão (Parte B) agora persistem pela interface — homologar clicando e confirmando após recarregar a página.

---

## 8. Registro da homologação

- **Homologado por:** ________________  **Data:** ____/____/______
- **Resultado:** ☐ Aprovado  ☐ Aprovado com ressalvas  ☐ Reprovado
- **Ressalvas / decisões de produto:**
  - RN-GMC-010 confirmada? ☐ Sim ☐ Não — _______________________
  - Parte B (role/remover/desabilitar) na interface: ☐ aceita via API ☐ pendência p/ próxima onda
  - Observações: _______________________________________________
