# Verificação — saneamento Sonar do api-personas-sinteticas-quali

**Branch:** `fix/sonar-api-personas-high` (worktree `/Users/user/Projetos/Aira/Plataform-sonar-personas`)
**Base:** `develop` @ `565e53e8` · **Medido em:** 2026-08-04

---

## Resultado

| Severidade | Antes | Depois | |
|---|---:|---:|---|
| **BLOCKER** | 1 | **0** | ✅ |
| **HIGH** | 39 | **5** | ⚠️ restam as 5 de P3 (adiadas por decisão) |
| **MEDIUM** | 22 | **0** | ✅ |
| **LOW** | 7 | **0** | ✅ |
| **Total** | **69** | **5** | |

| Métrica | Antes | Depois | |
|---|---:|---:|---|
| `coverage` | 56,4% | **67,6%** | +11,2 pontos |
| `duplicated_lines_density` | 0,6% | **0,0%** | |
| `sqale_index` (dívida declarada) | 1.093 min | **85 min** | −92% |
| `cognitive_complexity` (total) | 1.622 | **1.284** | −21% |
| `ncloc` | 9.457 | 9.824 | +367 (helpers nomeados + docstrings) |
| Suíte (`-m "not pg"`) | 200 ✅ / 2 ❌ | **320 ✅ / 0 ❌** | +120 testes |

### Por regra

| Regra | Antes | Depois | Como |
|---|---:|---:|---|
| `S3776` complexidade cognitiva | 19 | **5** | 14 funções decompostas; as 5 restantes são P3 |
| `S1192` literal duplicado | 18 | **0** | 8 constantes + supressão dirigida no corpus |
| `S1172` parâmetro não usado | 9 | **0** | removidos com todos os chamadores |
| `S3358` ternário aninhado | 6 | **0** | efeito colateral das decomposições + 1 extração |
| `S1481` variável não usada | 5 | **0** | |
| `S3457` f-string sem campo | 3 | **0** | |
| `S5754` `except:` nu | 2 | **0** | + 9 testes dos caminhos de falha |
| `S6796` `TypeVar` | 2 | **0** | PEP 695 |
| `S3516` retorno constante | 1 | **0** | **era o único BLOCKER** |
| `S125` `S108` `S7494` `S7500` | 4 | **0** | |

---

## O que NÃO foi feito

| Item | Motivo |
|---|---|
| 5 `S3776` em async/SSE/LLM (`sse.py:26`, `openai_client.py:153`, `entrevista_service.py:94`, `sintese_service.py:28` e `:230`) | **P3, adiado por decisão** — maior risco (falha intermitente que escapa de teste unitário) pelo menor ganho |
| 7 security hotspots (`S2245`, `random`) | Exigem revisão manual na UI do Sonar, não commit |
| `coverage` até 80% | Condição de gate à parte; subiu 11,2 pontos como efeito colateral |

### Estado do quality gate

Das 5 condições que estavam em ERROR, **2 fecham**:

| Condição | Antes | Depois | |
|---|---|---|---|
| `software_quality_medium_issues > 0` | 22 | **0** | ✅ **fecha** |
| `duplicated_lines_density > 3` | 0,6 | 0,0 | 🟢 seguia OK |
| `software_quality_high_issues > 0` | 39 | 5 | 🔴 **continua em ERROR** |
| `coverage < 80` | 56,4 | 67,6 | 🔴 continua |
| `security_hotspots_reviewed < 100` | 0,0 | 0,0 | 🔴 continua |
| `new_software_quality_medium_issues > 0` | 2 | a medir no CI | 🔴 |

> **O gate segue em ERROR.** Fechá-lo pela condição de HIGH exige a onda P3.

---

## Método

Toda contagem acima é do **scanner Sonar local**, adicionado em `f3efaa47` e
**calibrado contra o remoto** antes do primeiro uso: no baseline reproduziu
`ncloc 9457 · coverage 56,4 · duplicação 0,6 · hotspots 7 · BLOCKER 1 · HIGH 39 ·
MEDIUM 22 · LOW 7` e as 13 regras uma a uma. Sem essa calibração, nenhum número
deste relatório valeria como prova.

Refatoração de função pura foi sempre precedida de **teste de caracterização** que
congela a saída completa. Ao todo **74 goldens**.

---

## Armadilhas medidas no caminho

Registradas porque custaram tempo e nenhuma é óbvia:

1. **O scanner pegou 3 issues que eu mesmo introduzi** — `S107` (função nascida com
   15 parâmetros), `S1481` ×17 (variáveis órfãs após extração) e um **BLOCKER
   `S1845`** (método `_chips_demograficos` colidindo com o campo
   `_CHIPS_DEMOGRAFICOS`, que diferiam só na caixa). Todas seriam issues **novas** no
   CI, e o *new code period* é `PREVIOUS_VERSION` — cada linha tocada conta como
   código novo.

2. **`sonar:scan` não regenera a cobertura sem `--coverage`.** Pior: quando o código
   encolhe, o Sonar rejeita o XML velho inteiro (`line N is out of range`) e publica
   **0,0%**, o que parece regressão catastrófica e é só relatório defasado.

3. **O facet de `/api/issues/search` mente logo após uma análise.** Continuou
   reportando `S1481: 19` depois da limpeza, enquanto a consulta direta por regra já
   dizia 2. **Só a consulta por regra é confiável.**

4. **Golden gravado depois da refatoração não prova nada.** Aconteceu em T17: os 22
   goldens iniciais não cobriam `_corrigir_localizacao`, o bloco mais sutil dos dez.
   Escrevi 6 casos novos, **restaurei o código original para gravá-los** e só então
   reapliquei a refatoração.

5. **Suíte verde com comportamento alterado.** Em `_chips_demograficos` unifiquei
   três checagens de presença que no original são diferentes (`idade` aceita `0`,
   as outras exigem truthy). Nenhum golden cobria a distinção — a suíte passou.
   Peguei relendo o diff, não pelo teste.

6. **Git worktree quebra o Sonar local.** O compose deriva o nome do projeto do nome
   da pasta; numa worktree ele tenta subir uma segunda pilha e colide nos
   `container_name` fixos. O erro não menciona worktree nem projeto. Corrigido em
   `f3efaa47` detectando o projeto pelo label do container.

---

## Bug de produção encontrado e corrigido

`_gerar_lote` (`gerador_personas.py`) fazia a chamada recursiva de retry **sem
`return`**:

```python
except Exception as e:
    if retries == 3: ... return []
    retries = retries + 1
    await _gerar_lote(qtd_lote, retries)   # ← resultado descartado
```

O resultado ia para o lixo e a execução seguia para `for p in resultado.personas`,
com `resultado` nunca atribuído. **Toda falha do LLM virava
`UnboundLocalError`** em vez do retry pretendido. Como só dispara quando o LLM cai,
nenhum teste passava por ali e nenhuma regra do Sonar aponta isso.

Reproduzido antes de corrigir (`tests/unit/test_gerador_perfis_retry.py`).

---

## Pendências

- [ ] Confirmar estes números no **sonarlab remoto** após o merge disparar a análise
      do CI. Divergência entre local e remoto invalida este relatório — reportar,
      não reconciliar na mão.
- [ ] Onda **P3**: as 5 `S3776` restantes, para fechar a condição de HIGH do gate.
- [ ] Os 7 hotspots `S2245` precisam de revisão na UI (permissão de usuário).
- [ ] Duas divergências de default em `config.py` continuam: campo
      `personas_concurrency = 5` × fallback do validador `= 3`. Documentado no
      teste, não corrigido — seria mudança de comportamento.
