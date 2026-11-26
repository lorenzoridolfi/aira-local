# Decisões — studio-salvar-fases-v3

**D-1 — Só o `Continuar` do bloco Processo grava.** É onde as fases se editam. Os `Continuar` de Agentes e
Entregável seguem só rolando. **Origem:** usuário (28/09).

**D-2 — "Quem escreve" vira a coluna `writer`, e `consolidate` também é gravado.** O `writer` guarda o que a tela
mostra (slug do agente ou `orchestrator`), para quem consultar a tabela sem recalcular. O `consolidate` guarda a
fonte, para a tela recalcular ao reabrir. Hoje a tela nunca lê o `writer`: ela recalcula a partir de
`consolidate` + participantes (SF-10). **Origem:** usuário (28/09), opção recomendada.

**D-3 — `hitl` muda de BOOLEAN para TEXT** (`nunca`/`manual`/`sempre`), e não ganha uma coluna irmã
`gate_required`. **Origem:** usuário (28/09): "Troque o tipo dessa coluna para texto".
- O vocabulário é o do `PausaDaFase` do front (`phase-run-mode.ts:62`), em português, porque é o mesmo conceito
  com o mesmo nome dos dois lados. **Origem:** assumida.
- Conversão: `true→'manual'` (o `hitl: true` legado é o grau `gate`, que pausa só no Manual) e `false→'nunca'`.
  **Origem:** assumida, a partir de `pausaDaFase`.
- **Consequência:** o contrato da v3 muda (`hitl: bool → str`). O único consumidor é o `apps/web`, que muda na
  mesma entrega. Os dois escritores de `writer.py` convertem o booleano do `RecipePhaseDoc`.

**D-4 — Salva, e só avança se der certo.** Com erro, toast e permanece no bloco. **Origem:** usuário (28/09).

**D-5 — GET fresco → trocar `phases` → PUT.** O front não monta o `SquadCorpo` a partir da loja. Lê a ficha atual,
substitui só `phases` e remove as chaves de metadado (`version`, `status`, `updated_at`, `published_at`, `origin`),
que o `extra="forbid"` recusaria. **Por quê:** a loja não tem tudo que o corpo exige (`quality_gate_rubric`,
`readout_template`, `synthesizer_fallback_agent_slug`, `recipe_origin`…). Montar pela loja apagaria esses campos em
silêncio. **Origem:** assumida.

**D-6 — `task` é uma coluna TEXT separada de `tasks` (JSONB).** `tasks` é a nuance por assento, e `task` é a tarefa
da fase (N2.1). São chaves distintas no `PhaseSpec`. **Origem:** assumida.

**D-7 — Sem nova leitura após gravar.** O `useSquadDoBanco` não depende da versão, e o rascunho na loja já é o que
se gravou. Uma nova leitura só aconteceria ao trocar de squad ou dar F5. **Origem:** assumida.

**D-8 — O `PUT` da v3 não muda status.** O `Continuar` publicou o `decision-council`, que era rascunho: a v3 PROMOVIA
o rascunho vigente em todo `PUT` (D-3 de `squad-v3-crud-ai-crew`). Agora:
- rascunho vigente → reescrito no lugar, continua `draft` (`acao=salvar_rascunho`, sem tocar `published_at` nem
  `published_version_id`); se nada mudou, `inalterado`;
- publicada vigente → `vN+1` publicada, como antes (INV-10 não deixa reescrever a publicada). Um rascunho paralelo a
  ela fica como está;
- `POST` (criar) continua nascendo publicado.

Vale para as quatro entidades da v3, porque o escritor é um só. **Origem:** usuário (28/09): "o botão continuar não
pode alterar o status de rascunho para publicado", e em seguida "remova a alteração do status que encontra-se no
endpoint put". A primeira versão desta correção era um parâmetro opcional (`?manter_rascunho=true`). Ela foi trocada
pela regra no próprio `PUT`, a pedido.
