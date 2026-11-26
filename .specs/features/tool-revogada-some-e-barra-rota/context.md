# Tool revogada some do menu e barra a rota — Decisões do usuário

**Data:** 2026-09-18
**Antecede:** `tools-cliente-workspaces-ai-squad` (branch `feat/tools-cliente-workspaces-ai-squad`)

---

## D-1 — Esconder, não desabilitar

**Pedido:** "sistema DEVE ocultar a opção que encontra-se no side, quando a feature
flag estiver false."

**Decisão:** flag `false` ⇒ a entrada **não é renderizada**.

**Isto inverte a D-3 da entrega anterior**, que escolheu "desabilitar com o motivo,
nunca esconder", e contraria o comentário que o código carrega citando o
`66ea6602`.

**Por que a objeção do `66ea6602` não se aplica mais:** aquele commit removeu o
"esconder" de Espaços porque `useCanUseFeature('workspaces')` devolvia `false`
para `mjv-*` sem cliente — todo `@mjv.com.br` nasce com `workspaces: false` na
baseline (`api-app user.repository`). O item sumia e o MJV ficava sem caminho até
a tela que pede a escolha do cliente. O escape que entrou na semana passada
(`mjv-*` sem cliente ⇒ `true` para as tools do cliente) corrige exatamente essa
causa: o MJV não é mais barrado por tool nenhuma antes de escolher o cliente.

O que muda de verdade é o **cliente com a tool revogada**: antes via a entrada
apagada, agora não vê nada. É o comportamento pedido.

## D-2 — Esconder **e** barrar a rota

**Pergunta:** esconder resolve o menu, mas a rota continua aberta por URL direta.
O escopo inclui barrar a rota?

**Decisão:** **sim** — guard de rota, com redirect e aviso.

**Consequência:** isto deixa de ser controle de menu e passa a ser controle de
acesso de navegação. É a diferença em relação ao `66ea6602`, cujo argumento
central era "nunca foi controle de acesso, só de visibilidade" — agora é.

Segue valendo que quem impede **leitura de dados** fora de contexto é o
`useTenantScope`, no hook de dados. O guard barra a navegação, não a API.

## D-3 — "Criar novo espaço" também some

**Pergunta:** o `create_workspace` entra na regra? Ele não é entrada do side — é
item dentro do dropdown de Espaços, uma ação e não um destino.

**Decisão:** **sim, esconder também.** Flag `false` = não existe na tela, sem
exceção por tipo de elemento.

**Consequência aceita:** o dropdown muda de forma sem explicar por quê. Não há
rota para `create_workspace` (é modal), então este ponto é só visibilidade.
