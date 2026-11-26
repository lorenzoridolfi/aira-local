# Context — decisões tomadas na discussão (2026-09-16)

Registro das áreas cinzentas resolvidas **com o usuário** antes de escrever a spec. Cada decisão
aqui fecha uma pergunta que tinha mais de uma resposta válida.

---

## D-LAS-01 — "Convite pendente" **não** é status de membro; a tabela não absorve convites

**Pergunta.** O pedido original dizia que a coluna Status deveria poder mostrar `ativo`,
`convite pendente` "e outros". Mas quem tem convite pendente não é membro: desde a D-CLA-01
(11/09/2026) o `User` só nasce no aceite, e o convite é linha em `invitations`.

**Opções consideradas.**

- **(A) Tabela unificada** — convites viram linhas da tabela de usuários, com status
  `convite pendente` / `convite expirado`, e a seção separada some.
- **(B) Só membros** — a coluna Status só descreve quem é membro; convites continuam na
  `PendingInvitationsSection`.

**Decisão: (B) Só membros.**

**Por quê.** (A) atenderia ao texto do pedido, mas linha de convite não tem id de usuário, não tem
último acesso, não abre o painel de detalhe do acordeão e tem outro conjunto de ações
(reenviar/revogar vs. editar/remover) — seria uma segunda tabela fingindo ser a primeira. A seção
de convites já existe, já funciona e já foi especificada em `convite-por-link-de-aceite`.

**Consequência.** O texto "convite pendente" **desaparece por completo** da lista de usuários. Quem
procurar um convite olha a seção abaixo. Se um dia o produto quiser a visão única, é uma feature
nova, não um ajuste desta.

---

## D-LAS-02 — "Último acesso" mede **login**, não atividade

**Opções consideradas.**

- **(A) Último login** — grava em `VerifyCredentialsUseCase` (credencial local) e no
  `UserRepository.upsert()` (SSO, que já grava). Uma escrita por login.
- **(B) Última atividade** — grava também no refresh de token, com throttle (ex.: só se o registro
  tiver mais de 1h), aproximando-se de "esteve usando em".

**Decisão: (A) Último login.**

**Por quê.** É barato (1 `UPDATE` por login), não exige inventar um throttle, não mexe no fluxo de
refresh do api-auth, e o nome da coluna descreve exatamente o que ela mostra. A imprecisão
conhecida — quem fica logado uma semana seguida mantém a data em que entrou — é aceitável para o
uso real da coluna, que é "essa pessoa está usando o produto ou o assento está parado?".

**Consequência.** Refresh de token **não** atualiza o carimbo. Está como AC explícito (P1-B, AC 5)
para que ninguém "conserte" isso depois achando que é esquecimento.

---

## D-LAS-03 — O conjunto de status é fechado em três

**Decisão.** `ativo` · `nunca acessou` · `inativo`. Nada além disso.

**Por quê.** São os únicos deriváveis do que existe hoje:

```
ativo          → User.status = 'active'   e last_access_at preenchido
nunca acessou  → User.status = 'active'   e last_access_at nulo
inativo        → User.status = 'disabled'
```

`removed` já é filtrado da lista (`findAllByTenant` usa `status: { not: 'removed' }`) e `pending`
não ocorre mais desde a D-CLA-01 — a migration de backfill converteu os pendentes legados, e
`countActiveByTenant` já deixou de procurá-lo.

**Consequência.** Qualquer status adicional ("bloqueado por segurança", "suspenso por falta de
assento", "convite expirado") é mudança de modelo no api-app — campo novo, regra nova, migration —
e fica fora desta entrega. O usuário confirmou o conjunto fechado.

---

## D-LAS-04 — O formato da data **não** muda

**Histórico.** O pedido original pedia `dd/mm/yyyy`. Na discussão o usuário reverteu: *"mantenha o
formato como já, e não o dd/mm/yyyy"*.

**Decisão.** `formatLastAccess` (`MembersList.tsx:54`) fica **intocada**: `agora` · `há 45min` ·
`há 3h` · `há 2d` · e `29 abr 2026` (via `LAST_ACCESS_FMT`) acima de 7 dias.

**Consequência — e é o ponto.** Isso tira as telas MJV do raio de impacto. A `MembersList` é
consumida por Visão geral, drill-in de cliente MJV, Internos MJV, `OperationsPanel` e
`TenantDrillInContent`; se o formato mudasse, todas mudariam de leitura ou seria preciso uma prop
de variação no componente compartilhado. Com o formato preservado, a única mudança visível fora da
Visão geral é a coluna Status nova — que é consistência desejada, não efeito colateral.

---

## D-LAS-05 — Ausência de data é `—`, e quem explica é a coluna Status

**Opções consideradas.** `—` na data (status explica) · `nunca acessou` escrito na própria coluna
de data · `sem registro`.

**Decisão: `—` na coluna de data.** A coluna Status carrega o significado.

**Por quê.** Cada coluna diz uma coisa só. Escrever `nunca acessou` dentro de uma coluna chamada
"Último acesso" mistura data com estado — que é exatamente o defeito que estamos removendo (hoje um
badge de estado ocupa o lugar da data).

**Nota de implementação.** `formatLastAccess` **já** devolve `"—"` para valor ausente
(`if (!iso) return "—"`). Ou seja: `renderLastAccess` pode simplesmente delegar, sem `if` próprio.

---

## D-LAS-06 — Uma spec, dois MRs sequenciais

**Decisão.** Esta spec cobre a cadeia inteira, mas a execução sai em duas entregas:

| MR | App | Conteúdo |
|---|---|---|
| **1** | `api-app` | LAS-01…LAS-06 — o dado passa a existir e a trafegar |
| **2** | `web` | LAS-07…LAS-10 — coluna Status e fim do badge falso |

**Por quê.** As `fronteiras.md` do repo pedem um assunto por MR, e o histórico tem reverts de
entregas que juntaram assuntos demais. Além disso, isto é literalmente **uma correção de bug**
(a data) somada a **uma feature nova** (a coluna) — separar permite validar o backend em homolog
antes de mexer na tela.

**Consequência conhecida, e aceita.** Entre o MR 1 e o MR 2 a tela fica num estado intermediário:
quem logar depois do deploy do MR 1 passa a mostrar `agora` / `há 2h` corretamente, mas **quem
ainda não logou continua exibindo o badge errado "convite pendente"**, porque o front só para de
emiti-lo no MR 2. Não é regressão — é o bug atual sobrevivendo pelo intervalo entre os dois MRs.

---

## Fronteira de escopo reconhecida

A `aira-front` skill classifica qualquer caminho fora de `apps/web` como 🔴. Esta entrega **cruza
essa linha por necessidade**, e o usuário aprovou explicitamente: o MR 1 é inteiramente em
`apps/api-app`. Uma solução só no front é impossível — o dado não existe no banco nem no payload.
