# Decisões de contexto — `sonar-api-squad-overall`

Respondidas pelo usuário em **2026-08-03**, depois de a `spec.md` ter sido apresentada com o
retrato medido. Todas as quatro seguiram a recomendação.

---

## D1 — Como fechar C4 (`security_hotspots_reviewed`, o hotspot `S5247`)

**Decisão: medir primeiro, decidir depois.** A primeira tarefa da fase B é um A/B no SonarQube
**local**, não uma correção.

**Por quê:** o plano dependia de duas premissas que eu **não consegui verificar** e que, se
erradas, invalidam a fase inteira:

1. **`security_hotspots_reviewed` com zero hotspots é 100% ou some?** Não dá para responder por
   observação no `sonarlab`: dos 14 projetos da instância, **o menor tem 1 hotspot** — nenhum tem
   zero. Se a métrica ficar ausente, a condição pode permanecer em ERROR mesmo com o achado
   eliminado, e "fazer o hotspot desaparecer" deixa de ser um caminho.
2. **`sonar.issue.ignore.multicriteria` alcança *hotspot*?** A propriedade age sobre **issue**, e
   hotspot é entidade separada no modelo do SonarQube. A prova do front (`css:S4662`, 3→0) foi
   feita sobre *issue* — **não transfere**.

**Como aplicar:** o A/B é o mesmo desenho que deu validade à prova do front — dois projetos
virgens no local, com `ncloc` comparado nos dois lados. Sem o `ncloc` idêntico, "0 hotspots" é
compatível com "o arquivo não foi analisado", e a conclusão sai errada com aparência de evidência.

Os caminhos (a) ligar `autoescape`, (b) suprimir por propriedade e (c) pedir *Administer Security
Hotspots* à infra **continuam todos abertos** — a medição é que escolhe. Registrado que (c) é o
único que resolve os 14 projetos da instância, e não só este.

---

## D2 — Os 38 `S1192` do `catalog_seed.py`

**Decisão: mover o arquivo para `tests/`.** Ele sai de `sonar.sources` **por consequência de
estar no lugar certo**, não por exceção declarada.

**Por quê:** o arquivo não é código de produção, e isso está medido, não suposto:

- **3.896 ncloc — 39% do projeto inteiro — com 5 `lines_to_cover`** e `cognitive_complexity = 0`.
  É dado.
- **Nenhum módulo de `src/` o importa.** Os únicos consumidores são `test_store_catalog.py`,
  `test_catalog_squads.py` e `test_catalog_parity.py`. A única menção dentro de `src/` é um
  **comentário** em `catalog_profiles.py:28` dizendo que o seed está sendo descontinuado como fonte.
- O catálogo de runtime já vem do **banco** (14 tabelas `crew_*`), não deste módulo.

As alternativas foram recusadas por serem exceção onde não é preciso ter exceção: `sonar.exclusions`
esconderia o arquivo de **todas** as regras; `ignore.multicriteria` mantém em `src/` um módulo que
produção não usa; e extrair as 38 constantes **destruiria** a propriedade que o arquivo declara na
primeira linha — ser tradução fiel do mock do front, protegida por teste de paridade.

**Como aplicar:**

- Destino `tests/catalog_seed.py`, com `pythonpath = src tests` no `pytest.ini`. Assim os três
  testes seguem com `import catalog_seed` **sem alteração**, e a resolução é explícita — não
  depende da inserção implícita de `rootdir` do pytest (não há `__init__.py` em `tests/`).
- ⚠️ **`sonar.tests=tests` não garante que a regra silencie.** O Sonar aplica um conjunto de regras
  diferente a arquivo de teste, mas `S1192` pode continuar valendo lá. O critério da tarefa é o
  número no painel (`S1192` → 8), **não** a mudança de pasta. Se continuar reportando, o plano B é
  `sonar.test.exclusions` — que já existe no `sonar-project.properties` e cuja necessidade
  separada em relação a `sonar.exclusions` já foi medida em 30/07.
- Efeito calculado com os números reais: `ncloc` 10.030 → **6.134**; `coverage` 86,24% →
  **86,23%** (a condição verde **não** corre risco); HIGH 63 → **25**.

---

## D3 — `store.py:61` (`S7503`, `async def` sem `await`)

**Decisão: `# NOSONAR` com a justificativa no código.** Não reescrever o `db.write`.

**Por quê:** o `async` **é o contrato**. O `_op` é passado a `db.write`, cuja assinatura é
`Callable[[AsyncSession], Awaitable[T]]`; o corpo não tem `await` porque `s.add(...)` é síncrono.
Seguir a mensagem do Sonar — "remove the `async` keyword" — quebra o call site. Reescrever
`db.write` para aceitar callable síncrono mexeria no `asyncio.shield` que protege **todo** acesso
ao banco contra cancelamento de SSE, e o vazamento de conexão que esse shield evita já foi bug
real neste serviço. Trocar 1 achado de manutenção por risco no pool é mau negócio.

**Como aplicar:**

- ⚠️ **Conferir a sintaxe antes de escrever.** Um dos 11 achados desta mesma onda — `S7632` em
  `llm/provider.py:445` — é precisamente uma **supressão malformada** (`# noqa: BLE001 — texto
  livre`). Supressão que não suprime é pior que nenhuma: fica no código com cara de decisão.
- O comentário tem de dizer **por que** o `async` é obrigatório (o contrato do `db.write`), não
  apenas que a regra foi desligada.
- Este achado é o **único** de RELIABILITY do projeto: fechá-lo derruba `reliability_rating` de
  B para A (C1) **e** tira uma unidade de C2.

---

## D4 — Escopo dos 12 `S3776`

**Decisão: onda 2, spec separada.** Esta onda entrega as fases A, B e C.

**Por quê:** as fases A/B/C fecham **4 das 5 condições** sem risco de regressão de comportamento.
Os `S3776` são o único bloco que mexe no caminho quente do motor — `engine/runner.py` (complexidade
do arquivo 120), `llm/provider.py` (172), `routes/sessions.py` (82, e apenas **58,8% de
cobertura**, que é onde mora o SSE). Misturar refactor de motor com correção mecânica num mesmo
diff destrói a auditabilidade dos dois: quando a suíte quebrar, ninguém sabe qual metade quebrou.

**Como aplicar:** `software_quality_high_issues` **não zera** nesta onda — vai de 63 para 12, e a
condição C5 continua em ERROR até a onda 2. Isso é resultado esperado e está declarado nos
critérios de sucesso; não é falha da execução. A onda 2 herda o `SQGATE-08` desta spec e deve
começar por `routes/sessions.py:451` (complexidade 44) **com teste novo antes do refactor**.
