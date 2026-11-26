# Decisões do usuário

**D-1 — Espelho dos membros, restrito a card `live` com manifesto.** Inserir o que falta e
remover o que sobra. As alternativas foram: (a) só aditivo, que mantinha o contrato "nenhum
DELETE" mas deixava membro fantasma para sempre quando um manifesto perde um agente — o
mesmo defeito ao contrário, e a triagem passaria a anunciar um expert que o motor nunca
spawna; (b) espelho total, incluindo `skill_ids`, que apagaria a curadoria do seed (o
`facilitacao-sessao` do facilitador, que **não é método do corpus**, e a rubrica
`readout-opportunity-committee` no lugar de `readout-workshop` do manifesto).
Escolhido o meio: espelha o CONJUNTO e a ORDEM, preserva o `skill_ids` de quem fica.

**D-2 — Só membros; nenhum campo de texto do card.** `lead_title` continua `"Facilitador"`
mesmo com o manifesto pedindo `"Facilitador Estratégico"`, e a `mission` segue a do seed.
Motivo: `mission`/`lead_title` são curáveis pelo produto, e o
`test_nao_altera_curadoria_de_linha_existente` continua valendo sem exceção. A divergência
de texto fica registrada como dívida.

**D-3 — Escopo da entrega: spec + correção no código, com testes e MR.** Executar o script
contra os bancos de dev/homolog/produção é decisão de operação, fora desta entrega.

# Dívida registrada

- `squad-opportunity-committee`: `lead_title` `"Facilitador"` × manifesto
  `"Facilitador Estratégico"`; `mission` do seed × `description` do manifesto.
- Membro removido e reinserido depois perde o `skill_ids` curado — inerente ao espelho.
- A vitrine publica 54 experts contra 23 agentes no `crew_data`; os 31 excedentes só
  existem no seed e sustentam os 19 cards `preview`.
