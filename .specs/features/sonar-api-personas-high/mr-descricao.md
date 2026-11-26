Sanea as issues do Sonar do `api-personas-sinteticas-quali`: **69 → 5**.

O painel acusava 39 issues HIGH. Elas foram o ponto de partida, mas a onda fechou
também o único BLOCKER, as 22 MEDIUM e as 7 LOW.

## Resultado

| Severidade | Antes | Depois |
|---|---:|---:|
| BLOCKER | 1 | **0** |
| HIGH | 39 | **5** |
| MEDIUM | 22 | **0** |
| LOW | 7 | **0** |

| Métrica | Antes | Depois |
|---|---:|---:|
| Cobertura | 56,4% | **67,6%** |
| Duplicação | 0,6% | **0,0%** |
| Dívida declarada (`sqale_index`) | 1.093 min | **85 min** |
| Complexidade cognitiva total | 1.622 | **1.284** |
| Suíte (`-m "not pg"`) | 200 ✅ / 2 ❌ | **320 ✅ / 0 ❌** |

## ⚠️ O quality gate continua em ERROR

Das 5 condições vermelhas, **2 fecham** (`software_quality_medium_issues` e a
duplicação, que já estava OK). Seguem vermelhas:

- `software_quality_high_issues` — 5 restantes, todas da onda P3 **adiada por
  decisão**: `sse.py:26`, `openai_client.py:153`, `entrevista_service.py:94`,
  `sintese_service.py:28` e `:230`. São funções async/SSE/LLM: maior risco (falha
  intermitente que escapa de teste unitário) pelo menor ganho.
- `coverage` — subiu 11,2 pontos, mas o limite é 80%.
- `security_hotspots_reviewed` — os 7 hotspots `S2245` exigem revisão na UI do
  Sonar, não commit.

## 🐛 Bug de produção encontrado e corrigido

`_gerar_lote` (`gerador_personas.py`) fazia a chamada recursiva de retry **sem
`return`**. O resultado era descartado e a execução seguia para
`for p in resultado.personas`, com `resultado` nunca atribuído — **toda falha do LLM
virava `UnboundLocalError`** em vez do retry pretendido. Só dispara quando o LLM cai,
então nenhum teste passava por ali e nenhuma regra do Sonar aponta isso. Reproduzido
antes de corrigir (`tests/unit/test_gerador_perfis_retry.py`).

## Como isto foi verificado

Este MR adiciona o alvo `api-personas` ao Sonar local (`pnpm sonar:scan
--target=api-personas`). Antes do primeiro uso ele foi **calibrado contra o
sonarlab**: reproduziu o baseline número a número (`ncloc 9457 · coverage 56,4 ·
duplicação 0,6 · hotspots 7 · BLOCKER 1 · HIGH 39 · MEDIUM 22 · LOW 7`) e as 13
regras uma a uma. Toda contagem deste MR vem dele.

Refatoração de função pura foi sempre precedida de **teste de caracterização** que
congela a saída completa — **74 goldens** no total. Para a função de complexidade
279, a comparação é da string inteira do prompt; para o PDF, é a sequência de
chamadas ao FPDF (o binário carrega timestamp e o texto extraído não pegaria perda
de formatação).

## Destaques da revisão

**A função de 279** (`gerar_prompt_simulacao`, 484 linhas) foi decomposta em quatro
passadas medidas: 279 → 164 → 122 → 68 → 18 → fechada. As duas primeiras tiraram os
blocos de texto; as duas últimas atacaram o que sustentava o número — ~30 acessos
defensivos repetidos inline.

**Assimetrias preservadas e documentadas**, em vez de "corrigidas":
- `_bloco_valores` e `_bloco_historia` têm guarda que olha só 4 dos 8 campos que exibem.
- `_bloco_b2b` exige tipo B2B **e** ao menos um campo firmográfico.
- `_lista_ou_texto` × `_responsabilidades_texto` parecem iguais mas tratam número
  de formas diferentes.
- Os chips demográficos usam predicados **distintos** (`idade` aceita `0`, os outros
  exigem truthy).

**Uma supressão, não correção:** as 10 `S1192` de `_FILLERS`/`_HEDGERS` são corpus
linguístico (transcrições reais), não código — `"sei lá"` em sete perfis são sete
entradas independentes, e uma constante compartilhada criaria o acoplamento que a
regra deveria evitar. O corpus foi movido para um módulo de ~40 linhas **antes** da
supressão, para não mascarar `S1192` futuras nas outras 2.240 linhas de
`camada_psicografica.py`.

## Notas para quem revisar

- Cada onda é um **commit atômico e revertível**. Os commits de caracterização
  (só testes) podem ser revertidos sozinhos sem mudar comportamento.
- Os goldens **não devem ser regravados** para acomodar uma refatoração futura. Se um
  falhar, o comportamento mudou.
- `tests/unit/test_config.py`: dois asserts foram alinhados aos defaults vigentes
  (`gpt-5.4`, `personas_concurrency=5`), que haviam mudado em `f04c24f9` sem o teste
  acompanhar. É a **única** alteração de teste que não é adição, e foi feita no
  primeiro commit, antes de qualquer refatoração.
- `.specs/features/sonar-api-personas-high/verificacao.md` traz os números completos e
  as 6 armadilhas medidas no caminho.

## Pendências após o merge

- [ ] Confirmar os números no sonarlab quando o CI rodar. Divergência entre local e
      remoto invalida o relatório — reportar, não reconciliar na mão.
- [ ] Onda **P3** (5 `S3776`) para fechar a condição de HIGH do gate.
- [ ] Revisar os 7 hotspots `S2245` na UI do Sonar.
