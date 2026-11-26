# Deploy destravado + suíte do squad — Decisões do usuário

Decisões de 2026-08-04, tomadas depois do levantamento (`evidencia.txt`) e antes da
escrita da spec.

---

## Reenquadramento — o pedido não bate com o achado

O pedido foi: *"quando o CodeBuild API-SQUAD é executado está ocorrendo erro. Verifique e
crie uma spec para corrigir esses erros."*

**O CodeBuild não está com erro.** Os 8 últimos builds, exceto dois de 31/07 já
resolvidos, terminaram `SUCCEEDED`. O build de hoje publicou imagem no ECR, rodou o Sonar
com `ANALYSIS SUCCESSFUL` e reportou 87% de cobertura.

O que existe é **outra coisa, em dois níveis**:

1. **O deploy nunca roda.** A transição de entrada do stage `deploy` está desabilitada
   manualmente nos **6** pipelines desde 03/08. As execuções ficam `InProgress` para
   sempre, e nenhum serviço troca de container desde então.
2. **O log do build carrega 65 falhas de teste**, que não derrubam o build por decisão de
   design. É o que aparece em vermelho para quem abre o log — e é provavelmente o que
   motivou o pedido.

As duas decisões abaixo endereçam os dois níveis.

---

## D-1 — Reabrir as transições dos **6** pipelines

**Pergunta:** as transições estão fechadas desde 03/08 com o motivo "resolvação sonar".
Reabrir todos, só o API-SQUAD, ou manter fechado?

**Decisão:** **reabrir os 6** e drenar as execuções presas.

**Razão registrada:** a análise do Sonar roda dentro do stage **Build**, que é *anterior*
ao portão. Manter o deploy fechado não beneficia o Sonar em nada — só impede que qualquer
código chegue ao ambiente. O motivo que justificou fechar em 03/08 já não se aplica.

**Consequência aceita:** ao reabrir, 6 execuções represadas vão deployar de uma vez, em 6
serviços. Alguns estão parados desde 27/07 (`api-app`, `api-auth`, `api-gateway`) —
o salto de versão é de mais de uma semana nesses três.

---

## D-2 — Realinhar a suíte **nesta mesma spec**

**Pergunta:** as 65 falhas vieram da MR !297, que entregou só dados por decisão de escopo.
Consertá-las exige editar `tests/`. Nesta spec ou em outra?

**Decisão:** **nesta mesma spec.**

**Razão registrada:** enquanto a suíte estiver vermelha, uma regressão de verdade fica
**invisível**. O passo de teste é não-bloqueante e ninguém é avisado — o build fica verde
com 65 falhas ou com 66, e nada no pipeline distingue os dois casos. Destravar o deploy
sem consertar a suíte significa passar a implantar código sem rede de proteção nenhuma.

Isso absorve o que eu havia proposto como spec separada
(`squad-corpus-financeiro-coerencia`), na parte de testes.

---

## O que continua fora, e por quê

**Re-ingestão do corpus no RDS dev.** O levantamento mostrou que
`CREW_CORPUS_SOURCE = files` no ambiente: o motor lê o corpus do **disco da imagem**, não
do banco. Então a vitrine fica correta assim que a imagem nova subir (T1), sem depender de
ingestão.

⚠️ **Isso corrige o que eu afirmei antes.** Eu havia dito que a vitrine mostraria 6 cards
para um corpus de 2 até a ingestão rodar. Isso valeria em modo `db`; em `files`, não vale.
O que mantém a vitrine errada hoje é a **imagem velha**, não o banco.

O banco segue defasado e isso importa para quem rodar em modo `db` — mas é item de outra
entrega, não desta.
