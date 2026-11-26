# UAT — `studio-agentes-sem-mock` (T19)

**Quem roda**: uma pessoa, no navegador. **Não dá para automatizar esta parte** — o
`playwright` MCP não conectou nesta sessão, e metade do roteiro depende de trocar de
cliente, dar F5 e olhar a aba Network.

**Como subir**: `pnpm --filter web dev`, com a `api-ai-squad` apontando para um banco que
tenha o `ai_crew` migrado até `b4d7f2e6c318`.

**Como usar**: cada item tem **o que fazer**, **o que tem de acontecer** e **o que é
falha**. Falha é diferente de "está feio" — anote as duas coisas, mas separadas.

---

## 1. R-9 — o acervo de agentes é compartilhado, as personas não

A prova central da entrega. Se só um item for rodado, que seja este.

| | |
| --- | --- |
| **Fazer** | Abrir a aba **Agentes** do compor com o cliente A no seletor do topo. Anotar os nomes da grade. Trocar para o cliente B. |
| **Tem de** | Os **agentes continuam exatamente os mesmos**. As **personas mudam**. |
| **Falha** | Agente aparecer/sumir ao trocar de cliente — significa que o `useStudioAgents` ganhou escopo de cliente que ele não deve ter. |

Depois, na sub-aba **Personas**: trocar de cliente tem de **refazer** as chamadas. Com o
cliente B, nenhuma pessoa do cliente A pode sobrar na grade (o cache por grupo é zerado
na troca de escopo — se sobrar alguém, o `scopeKey` não está chegando).

## 2. `mjv-admin` sem cliente

| | |
| --- | --- |
| **Fazer** | Pôr o seletor do topo em **Visão geral** (sem cliente) e abrir a sub-aba Personas. |
| **Tem de** | Aparecer *"Escolha um cliente no seletor do topo para ver as personas sintéticas dele."* |
| **Falha** | Aparecer *"Nenhuma persona sintética gerada ainda."* — essa frase afirma que o acervo está vazio, e sem cliente ninguém perguntou nada a ele. |
| **Falha grave** | Aparecer personas. Significaria `x-customer-id: ""` indo no fio, e o backend resolvendo o cliente DEFAULT — personas de um cliente que ninguém pediu. |

Com o cliente fora, as **outras sub-abas continuam inteiras** (Todos, Especialistas,
Stakeholders listam agentes normalmente).

## 3. A barra de grupos das Personas — o que mudou na T16

| | |
| --- | --- |
| **Fazer** | Sub-aba Personas, com cliente. Olhar a barra de grupos. |
| **Tem de** | **Não existir o botão "Todos"**, e o **primeiro grupo já vir aberto**. Com um grupo só, a barra continua aparecendo. |
| **Fazer** | Abrir a aba Network, limpar, e clicar num segundo grupo. |
| **Tem de** | **Uma** requisição, `GET /personas/grupos/{id}/personas`, do grupo clicado. |
| **Fazer** | Voltar para o primeiro grupo. |
| **Tem de** | **Nenhuma requisição** — é o cache por grupo (TD-4). |
| **Falha** | Uma chamada por grupo na montagem. São N chamadas contra um limite de 100/min. |

**A consequência a confirmar com produto**: a busca da aba, nesta sub-aba, agora vale
sobre **o grupo aberto**, não sobre todas as personas do cliente. Buscar o nome de alguém
de outro grupo não acha. Isso é esperado; a pergunta é se é aceitável.

## 4. Criar agente → F5

| | |
| --- | --- |
| **Fazer** | Aba Agentes → "Criar agente" → nome, descrição, escolher um avatar, adicionar um método pelo seletor → Salvar. Depois **F5**. |
| **Tem de** | O agente continuar lá, **com o avatar e com o método**. |
| **Falha** | Sumir no F5 — seria escrita que não chegou ao banco. |
| **Falha** | Voltar sem o avatar ou sem o método — seria o `PUT` total zerando campo (F-2). |

Enquanto estiver nisso: **editar um agente que JÁ TEM dossiê vinculado**, salvar, e
conferir que o **dossiê continua lá** depois do F5. É o caso que a F-2 protege e que
nenhum teste de tela alcança.

## 5. Excluir agente escalado

| | |
| --- | --- |
| **Fazer** | Abrir a ficha de um agente que está no elenco de algum squad → "Apagar" → confirmar. |
| **Tem de** | Abrir um **diálogo nomeando os squads** que impedem. O agente **fica** na lista. **Nenhum toast de erro.** |
| **Fazer** | Apagar um agente que não está em squad nenhum. |
| **Tem de** | Sumir da lista e dos seletores. A ficha aberta fecha. |

⚠ **Ele é ARQUIVADO, não apagado** — o slug segue reservado. Tentar criar outro agente com
o mesmo slug tem de dar uma recusa que **diga isso**, não um "já existe" genérico.

## 6. O editor de agente pela rota — `/canvas/library/agents/:slug/edit`

A outra porta, que a T17 ligou ao banco.

| | |
| --- | --- |
| **Fazer** | Abrir a URL direto, com um slug que existe. |
| **Tem de** | Passar por *"Carregando agente…"* e abrir com a **lente** e as **tensões** preenchidas. |
| **Fazer** | Digitar `/` no editor de prosa. |
| **Tem de** | O menu listar **métodos E dossiês**. (Até a T17 só listava métodos.) |
| **Fazer** | Editar a lente, salvar, F5. |
| **Tem de** | A lente nova estar lá. O toast é do servidor — **não pode** aparecer "Válido nesta aba até a rota de escrita do painel existir". |
| **Fazer** | Abrir a URL com um slug inventado. |
| **Tem de** | "não está na biblioteca". |
| **Fazer** | Derrubar a API e abrir a URL de um slug que existe. |
| **Tem de** | *"Não foi possível abrir este agente."* com **Tentar de novo** — **não** "não está na biblioteca". |

## 7. O que a T18 tirou da tela — confirmar que sumiu

- **"Squads que usam este agente"** não aparece mais na ficha nem no editor. Era a fixture.
- O seletor de método **não tem mais "Criar método"**. Buscando algo que não existe, ele
  diz *"Cadastre-o na aba Métodos"*.
- A ficha em edição **não tem mais** o helper "Salvar vale nesta sessão do navegador".

## 8. 🔴 O residual declarado — precisa de decisão

| | |
| --- | --- |
| **Fazer** | Criar um método **pela aba Métodos** (ou usar um que só exista no banco), vinculá-lo a um agente pelo seletor do repertório, e depois **clicar nesse método** na coluna do repertório. |
| **Esperado hoje** | O painel do método **não abre** — `methodOf` devolve `null` porque `state.methods` ainda é a fixture. |
| **Por quê** | O `GET /squad/v3/methods` devolve resumo, sem o corpo do card. A rota que traz existe (`GET /squad/v3/methods/{slug}`), mas ligá-la é trabalho da spec `studio-metodos-crud` (D-3). |
| **Decidir** | Aceitar como dívida conhecida, ou puxar para esta entrega. |

## 9. Voltar da ficha para o plano

O bug que a T14 caçou: rolar para um bloco que ainda não existe.

| | |
| --- | --- |
| **Fazer** | Entrar na ficha de um agente pelo bloco "2 · Agentes" do plano, salvar, e deixar voltar. |
| **Tem de** | A página **rolar até o bloco Agentes**. |
| **Falha** | Voltar e ficar no topo. |

## 10. Network, tema e teclado

- **Network**: recarregar a aba Agentes com a aba aberta. `GET /squad/v3/agents` **uma
  vez**. `GET /squad/v3/methods` **uma vez**. `GET /squad/v3/dossiers` **uma vez**. Abrir
  uma ficha dispara **um** `GET /squad/v3/agents/{slug}`; reabrir a mesma ficha dispara
  outro (é sob demanda, sem cache) — isso é esperado, mas vale medir se incomoda.
- **Tema**: claro e escuro nas quatro sub-abas, no diálogo de bloqueadores e no seletor de
  método.
- **Teclado**: chegar ao botão "Apagar" da ficha só com Tab, e fechar o diálogo de
  bloqueadores com Esc.

---

## Portões (sem navegador)

| Portão | Baseline T0 | Agora | |
| --- | --- | --- | --- |
| `alembic heads` | 🔴 2 heads | ✅ **1**: `b4d7f2e6c318` | subiu |
| `web typecheck` | ✅ limpo | ✅ limpo | igual |
| `web test` (`src/features/aira-squad`) | 2 failed / 1714 passed | ✅ **2 failed / 1793 passed** | as 2 são as mesmas do `SquadSessionCard` |
| `sem-mock` | 🔴 23 (17 desta entrega) | ⚠ **10** — 4 comentários + 6 `loadStudioCorpus` de squads | ver o registro da T18 |
| `back-pg` | 🔴 INOPERANTE (531 errors) | _medindo_ | |
| `back-rapido` | 18 failed / 1740 passed / 540 skipped | _a medir_ | |

---

## 🔴 O que a UAT NÃO resolve, e continua bloqueando o merge

1. **`alembic current` em `dev` e `homolog`.** Não são alcançáveis desta máquina. Se
   qualquer um estiver em `d1a4b7e92c05`, `e3c6d9a15b28` ou `f2b8c5a91d47`, a T1 apagou a
   revisão que eles têm gravada e é preciso migration de reparo. **Isto é replanejamento,
   não ajuste.**
2. **Alinhar com quem entregou `studio-dossies-crud`** — a T1 reescreveu as migrations dela.
3. **Avisar quem usa o `aira_app` local** que ele fica órfão depois da T1 (B-2).
4. **Avisar a `studio-metodos-crud`** que o `down_revision` que ela planejava não existe mais.
