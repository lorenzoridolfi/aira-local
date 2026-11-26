# Context — decisões do usuário (discuss)

Registrado em 2026-08-25. Estas decisões resolvem as áreas cinzentas levantadas durante o
mapeamento e estão referenciadas na `spec.md` como D-01, D-02 e D-03.

## D-01 — `correlation_id` da pesquisa qualitativa

**Pergunta**: usar o `entrevista_id` ou um `uuid4` por requisição?

**Decisão**: **`entrevista_id`**.

**Por quê**: permite `SUM(total_tokens) WHERE correlation_id = <entrevista_id>` como custo real
de uma pesquisa — questionário à parte (ver D-02). Um `uuid4` por request espalharia o custo de
uma mesma pesquisa por vários ids (`/v2/iniciar` e `/sintetizar` são requests distintos),
tornando a agregação só reconstituível por tenant + janela de tempo.

**Custo aceito**: o `entrevista_id` nasce dentro do generator (`entrevista_service.py:612`) e o
escopo precisa dele antes do primeiro passo. Obriga a pré-gerar o id na borda HTTP e passá-lo
para o service (RN-011), em vez de simplesmente envolver a rota.

**Alternativa descartada**: `uuid4` por requisição — escopo todo na borda HTTP, implementação
mais uniforme com a geração de personas, mas sem agregação por pesquisa.

---

## D-02 — correlação do `/questionarios/gerar`

**Pergunta**: o questionário roda antes de a entrevista existir. Dar a ele um `uuid4` próprio ou
fazer o front correlacionar?

**Decisão**: **o front gera um `setup_id` e envia nas duas pontas**.

**Por quê**: o roteiro é regenerado várias vezes durante o setup até o usuário aprovar. Com um
`uuid4` por chamada, cada regeneração vira uma linha órfã e o custo do setup fica invisível como
unidade. Com o `setup_id`, as regenerações agregam, e persistir o valor na entrevista
(`setup_correlation_id`) liga o custo do setup ao custo da pesquisa que nasceu dele.

**Custo aceito**: muda o contrato de `POST /personas/questionarios/gerar` e dos endpoints de
entrevista v2, exige migração Alembic e mudança em três arquivos do `apps/web`. Mitigado por
tornar o campo **opcional** — o backend pode subir antes do front sem quebrar nada (RN-012,
RN-014).

**Alternativa descartada**: `uuid4` próprio por chamada — zero mudança de contrato, mas sem
vínculo entre roteiro e pesquisa.

---

## D-03 — falha na publicação do evento

**Pergunta**: manter fail-open puro, adicionar retry com backoff, ou buffer com flush assíncrono?

**Decisão**: **fail-open + retry com backoff**.

**Por quê**: com 12 operações medidas (contra as 6 de hoje) e uma pesquisa de 20 personas
gerando 20+ publicações, a perda por blip de rede deixa de ser desprezível. Retry cobre o caso
comum sem redesenhar o sink.

**Custo aceito**: retry no caminho crítico pode somar latência quando o `api-app` está fora.
Mitigado por circuit breaker (RN-017) e reuso de conexão (RN-018) — o caminho feliz não paga nada.

**Alternativa descartada**: buffer + flush assíncrono (fila em memória ou Redis + worker). Mais
robusto e tira a latência da geração, mas muda o desenho do sink e vira feature própria. Fica
como follow-up natural se o retry se mostrar insuficiente.
