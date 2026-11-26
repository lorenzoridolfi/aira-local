# 033 — Mínimo do assento conta a mesa inteira

**Bug:** em `/canvas/studio/squads/squad-de-credito-ao-produtor/workflow` aparecia
"O assento panelist está sem agente. O processo exige pelo menos 3." com 3 agentes na mesa.

**Causa:** no banco, `panelist` (min 3, do template) tinha 1 agente; os 2 escolhidos à mão
entraram por `assentoNovo` (`compose/cast.ts`), cada um num assento próprio. A regra de
lotação (`lib/studio-validate.ts`) contava só o assento — e a frase dizia "sem agente" para
qualquer lotação abaixo do mínimo, mesmo com 1 sentado.

**Decisão (usuário, 07/10):** o `minCount` conta a mesa inteira; o `maxCount` segue por assento. Assento sem ninguém continua erro "sem agente" (ajuste ao rodar o ComposeView.test).

**Done when:** 3 agentes na mesa satisfazem `panelist ≥ 3`; mesa abaixo do mínimo diz quantos
agentes tem; mesa vazia mantém "sem agente".
