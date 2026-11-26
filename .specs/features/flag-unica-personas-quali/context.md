# Flag única para Personas e Pesquisa Quali — Decisões do usuário

**Data:** 2026-09-18
**Antecede:** `tools-cliente-workspaces-ai-squad` e `tool-revogada-some-e-barra-rota`
(mesma branch, `feat/tools-cliente-workspaces-ai-squad`)

---

## D-1 — A chave é `personas_sinteticas`; o rótulo, "Personas Sintéticas"

**Decisão:** a flag unificada reaproveita a chave `personas_sinteticas`. O rótulo
no card do admin passa de "Personas" para **"Personas Sintéticas"**.

**Por quê:** metade dos dados já gravados fica no lugar — só `pesquisa_quali`
vira alias de leitura. E o rótulo passa a casar com o nome do grupo do sidebar
que o próprio pedido cita, então o admin consegue ligar o card ao que some da
tela. "Personas" sozinho mentiria: o card também liga e desliga a Quali.

## D-2 — Fusão por OR: uma ligada basta

**Pergunta:** cliente ou membro com as duas flags em estados diferentes — o que a
unificada vira?

**Decisão:** **OR**. Basta uma das duas ligada para a unificada valer ligada.

**Por quê:** ninguém perde acesso no deploy. O caminho AND geraria perda
silenciosa para quem hoje usa só Personas, e o admin só descobriria pelo chamado
do cliente.

**Consequência aceita:** quem tinha só Personas **ganha** a Pesquisa Quali. É
ampliação silenciosa, mas visível e reversível no painel do admin — ao contrário
da perda, que aparece como defeito.

**Consequência de produto:** os planos P e M se diferenciam hoje exatamente na
Quali (`P: pesquisa_quali false`, `M: true`). Com OR, os dois passam a ter a tool
ligada e o **P perde esse diferenciador**. Se o P precisa continuar diferente do
M, isso agora tem de vir de outra tool — não das Personas.

## D-3 — Um runbook só, mirando o vocabulário final

**Pergunta:** o backfill pendente da entrega anterior (`tools-cliente-workspaces-ai-squad/RUNBOOK.md`)
— como fica?

**Decisão:** **reescrever** aquele runbook para o vocabulário final, numa passada
só: `'Personas'`, `'Pesquisa Quali'` e `pesquisa_quali` → `personas_sinteticas`.

**Por quê:** ele não rodou em ambiente nenhum, então não há estado intermediário
a considerar. Dois backfills em sequência seriam dois passos e duas janelas de
erro para chegar no mesmo lugar.
