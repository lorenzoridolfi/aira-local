# Decisões de contexto — `sonar-api-squad-onda-2`

Respondidas pelo usuário em **2026-08-03**, depois do retrato medido na análise `a1701bb7`
(2026-08-03T22:53 UTC) e **antes** de a `spec.md` ser escrita. As quatro seguiram a recomendação.

---

## D1 — O hotspot `S5247` (C4) entra nesta onda?

**Decisão: não. Só os 13 HIGH.** A onda fecha C5 e C6; `security_hotspots_reviewed` continua em
0,0% e **o gate continua em ERROR ao fim da onda**.

**Por quê:**

- O hotspot é `autoescape=False` no `Environment` que renderiza **todo** entregável, com conteúdo
  produzido pelo LLM a partir de texto do usuário. É caminho de injeção real, não ruído. Ligar
  `autoescape` sem marcar `|safe` nos pontos legítimos quebra a renderização **em silêncio** — e o
  readout é o último passo de uma sessão que já gastou dezenas de chamadas de LLM.
- Misturado a um refactor de motor, um entregável quebrado passa a ter duas causas possíveis. A
  onda 1 já pagou esse preço uma vez, quando um `S2638` novo ficou três fases sem ser atribuído a
  quem o criou.
- **Medido em 03/08, não suposto:** `GET /api/hotspots/show` responde **`canChangeStatus: false`**
  para o User Token do usuário — cujas permissões globais são apenas `provisioning` e `scan`.
  Marcar como *reviewed* no painel **não é** um caminho disponível a esta conta; exige
  *Administer Security Hotspots*, ou seja, pedido à infra.

**Como aplicar:** declarar nos critérios de sucesso que o gate **permanece vermelho**. Quem
executar não deve tratar isso como falha, nem "aproveitar o embalo" para mexer no autoescape. O
hotspot vira spec própria, e ali valem os três caminhos que a onda 1 mediu (corrigir · suprimir por
propriedade — que **alcança** hotspot, medido em A/B · pedir permissão). Que os três fechem a
condição **não os torna equivalentes**.

---

## D2 — Os três `S3776` "lineares"

**Decisão: refatorar todos os 12.** Nenhuma supressão planejada.

**Por quê:** `config._provider_requirements` (19), `deliverable._coerce` (21) e
`corpus/graph.validate` (27) são cadeias de `if`/`for` achatadas que hoje se leem de cima a baixo —
o caso em que quebrar em helpers pode piorar a leitura para agradar a métrica. Ainda assim,
suprimir criaria precedente ruim num repositório que **acabou de corrigir uma supressão
malformada** (`S7632`, `# noqa: BLE001 — texto livre`, onda 1). A regra passa a ser: cada extração
se justifica sozinha como código melhor.

**Como aplicar:** a válvula de escape é **parar, não suprimir**. Se numa dessas três o diff ficar
pior de ler, a tarefa não vira `NOSONAR` por conveniência — vira decisão registrada neste arquivo,
com o diff descartado anexado ao raciocínio, e a condição fica em aberto até alguém decidir. Uma
supressão só entra assim: com o porquê no código, e sabendo que o achado seguiu vivo.

---

## D3 — O `S2638` de `provider.py:398`

**Decisão: dar à base um laço de retry de verdade.** A base passa a aceitar `retries` **e a
usá-lo**; as assinaturas voltam a casar.

**Por quê:** dos três caminhos avaliados na onda 1,

| Caminho | Efeito | Veredito |
| --- | --- | --- |
| Reverter a T1.3 | `S2638` some, `S1172` volta | **Recusado** — quebra C2, que já está verde |
| Tirar `retries` do override | assinaturas casam sem mudar comportamento | Recusado — o laço perde o knob, e `test_openai_compat_provider.py:156` usa `retries=1` justamente para não dormir 1 s por tentativa |
| **Laço real na base** | fecha `S2638`, mantém `S1172` fechado, e Anthropic/Stub passam a ter retry | **Escolhido** |

O terceiro é o único que resolve a assimetria em vez de escondê-la: hoje quem chama `structured`
num `AnthropicProvider` faz **uma** tentativa e num `OpenAICompatProvider` faz `LLM_MAX_RETRIES` —
mesma API, comportamentos diferentes, sem nada no tipo que avise.

**Como aplicar:**

- ⚠️ **É mudança de comportamento, não refactor mecânico.** Exige teste novo cobrindo o retry no
  caminho da base, com o `sleep` neutralizado — um teste que dorme 1 s por tentativa vira imposto
  em todo build.
- O docstring atual da base **argumenta contra** aceitar `retries` ("seria um no-op silencioso…
  Não repor sem antes existir o laço"). Essa condição passa a estar satisfeita: o laço existe. O
  docstring tem de ser reescrito no mesmo commit, senão fica um comentário que contradiz o código
  três linhas abaixo.
- `provider.py:398` carrega **dois** achados (`S2638` e `S3776`). Ordem obrigatória, e a
  possibilidade de fechar os dois num diff só (template method) está na `spec.md` como **proposta a
  validar**, não como decisão tomada.

---

## D4 — `routes/sessions.py:456` (complexidade 44, cobertura do arquivo 58,9%)

**Decisão: teste de caracterização antes do refactor.** Uma tarefa só para o teste, que **passa
contra o código atual**, e só então a extração.

**Por quê:** é a maior complexidade do serviço (44) no arquivo com a pior cobertura entre os alvos
(58,9%, 115 linhas descobertas), e é o **protocolo ao vivo** entre front e motor. Um `yield` a
menos no catch-up não quebra teste nenhum hoje — quebra a tela de alguém amanhã. Some-se o chamado
aberto de queda do SSE após ~2 min, ainda **sem diagnóstico**: refatorar ali sem rede é escolher
não saber se foi o refactor.

**Como aplicar:**

- O critério do teste é **passar sem tocar em produção**. Se precisar alterar `src/` para o teste
  passar, não é caracterização — é mudança de comportamento disfarçada, e o refactor já começou
  errado.
- Casar o **texto** dos eventos SSE (`event: …\ndata: …`), não só o efeito. É o texto que o
  `EventSource` do front lê.
- ⚠️ **Vigiar `new_coverage`.** O New Code period é `PREVIOUS_VERSION`: código refatorado conta
  como **novo**. Extrair um trecho descoberto transforma linha velha descoberta em linha **nova**
  descoberta, e `new_coverage` (hoje 94,6%, limite 80) é uma condição verde que pode virar ERROR
  sem que ninguém tenha piorado nada. O teste desta fase é o que compra essa folga.
- A borda que nenhuma extração pode mover: `broker.subscribe` **antes** da leitura do store (para
  não perder evento) e `broker.unsubscribe` no `finally` (para não vazar assinatura).
