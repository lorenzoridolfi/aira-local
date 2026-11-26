# Verificação — saneamento do Sonar (overall), api-personas-sinteticas-quali

**Data**: 2026-08-04 · **Branch**: `fix/sonar-api-personas-overall` · **Base**: `c8e93150`
**Worktree**: `/Users/user/Projetos/Aira/Plataform-sonar-personas-overall`

Todos os números abaixo foram **medidos**. Nenhum é esperado ou estimado.

---

## 1. Gates da suíte

Executados do zero, na sequência exata do `pre_build`, contra um Postgres
`postgres:16-alpine` **novo e vazio** (a única diferença do CI é a porta 55432 no host,
porque a 5432 local está ocupada pelo `aira-postgres` de dev).

| Gate | Comando | Resultado |
|---|---|---|
| **full** | `node scripts/test-coverage.mjs` com `PERSONAS_QUALI_TEST_DB` + `DATABASE_URL` | **398 passed, 0 failed** |
| **quick** | `pytest tests -q -m "not pg"` sem as variáveis | **320 passed, 78 deselected** |
| **cobertura** | mesmo comando do gate full | **TOTAL 5280 stmts, 744 miss → 86 %** |

O script imprimiu o modo escolhido nos dois casos — degradar para cobertura parcial em
silêncio era o risco principal do desenho, e ele não existe.

## 2. Análise estática (SonarQube local 26.2.0.119303, projeto `probe-personas-overall`)

Projeto **virgem**, sem nenhuma issue marcada como resolvida — é o único jeito de a
medição valer como prova.

| Métrica | Antes (remoto, 2026-08-04 16:49Z) | Depois (probe local) |
|---|---|---|
| `coverage` | 67,6 % ❌ | **85,9 %** ✅ |
| `software_quality_high_issues` | 5 ❌ | **0** ✅ |
| `software_quality_medium_issues` | 0 ✅ | 0 ✅ |
| `security_hotspots` | 7 | **0** |
| `security_hotspots_reviewed` | 0,0 % ❌ | **métrica ausente** ✅ |
| `bugs` / `vulnerabilities` | 0 / 0 ✅ | 0 / 0 ✅ |
| `duplicated_lines_density` | 0,0 ✅ | 0,0 ✅ |

Com zero hotspots a métrica `security_hotspots_reviewed` deixa de ser publicada, a
condição some da lista avaliada e o gate para de reprovar por ela.

As 5 issues `python:S3776` (CC 34, 36, 28, 21 e 16) não aparecem mais em nenhuma forma.

## 3. Duas coisas que só a medição pegou

### 3.1 A supressão nova desativou a antiga, em silêncio

A primeira versão do commit de hotspots acrescentou um **segundo**
`sonar.issue.ignore.multicriteria=` no fim do `sonar-project.properties`. Em arquivo
`.properties` chave repetida não soma — a última vence. A declaração anterior
(`corpusFala`, que suprime `S1192` no corpus linguístico) foi desligada sem nenhum aviso
do scanner, e o probe local passou a reportar **10 issues HIGH** de `S1192`.

Ou seja: naquele estado, a MR teria trocado 5 issues HIGH por 10 — piorando exatamente a
condição que se propôs a fechar, com o gate acusando o mesmo `ERROR` por outra causa.
Corrigido para uma lista única (`corpusFala,pseudoRandomPersona`), com o aviso escrito no
ponto do arquivo onde a próxima pessoa vai editar.

**O A/B em projeto virgem foi o que pegou.** Nem a suíte, nem o `sonar-buildspec-check`,
nem a leitura do diff mostrariam isso.

### 3.2 O refactor perdia o prompt reconstruído

Na primeira versão de `_reconstruir_prompt_da_calibracao`, uma falha de escrita no banco
fazia a função devolver `None` — e a entrevista cairia no roteiro genérico. O original
atribuía o prompt **antes** do bloco de persistência, dentro do mesmo `try/except: pass`,
então uma falha de banco perdia só o cache. Corrigido antes do commit.

## 4. Achado FORA do escopo — não corrigido aqui

`application/sintese_service.py` grava `str(e)` da exceção da LLM dentro do texto da
síntese, que é **persistido e devolvido ao cliente**:

- `_sintetizar_bloco` → `f"Erro ao gerar síntese: {str(e)}"`
- `_sintetizar_pergunta` → `f"Erro: {str(e)}"`

Exceção de SDK OpenAI/Azure costuma trazer endpoint, deployment e nome de modelo. Isso
contraria a regra de nunca expor a LLM ao cliente. O comportamento foi **preservado**
neste trabalho de propósito: as tasks T7/T8 exigem comportamento idêntico, e misturar uma
correção de exposição num commit de refactor esconderia as duas coisas. Fica registrado
como candidato a onda própria — e a varredura deve cobrir a superfície inteira, não só
estes dois pontos.

## 5. Cobertura por requisito

| ID | Requisito | Como foi verificado | Status |
|---|---|---|---|
| SONP-01 | Postgres descartável no CI | sequência do `pre_build` executada ponta a ponta | ✅ |
| SONP-02 | `test-coverage.mjs` condicional | os 2 modos exercitados, cada um imprimindo o que escolheu | ✅ |
| SONP-03 | guarda anti-RDS | URL de RDS → exit 1 antes de rodar qualquer teste | ✅ |
| SONP-04 | head do Alembic derivado | `test_migrations` verde; head `m3f4a5b6c7d8`, alvo de downgrade `j0e1f2a3b4c5` preservado | ✅ |
| SONP-05 | shape com `atributos_*` | `test_entrevista_service` verde; origem das 3 chaves confirmada na produção | ✅ |
| SONP-06 | `openai_client.structured` | ausente da lista de `S3776` no probe | ✅ |
| SONP-07 | `_processar_uma_persona` | idem | ✅ |
| SONP-08 | `_sintetizar_events` | idem | ✅ |
| SONP-09 | `gerar_entrevista_stream` | idem | ✅ |
| SONP-10 | `sse._wrap` | idem | ✅ |
| SONP-11 | 7 hotspots `S2245` | `security_hotspots` = 0 no probe | ✅ |

11 de 11 verificados.

## 6. O que só o CI pode provar

A medição local prediz o painel — o baseline de 67,6 % foi reproduzido statement a
statement (1690/5218) antes de qualquer mudança. Mas três coisas só a primeira análise
remota confirma:

1. **`new_software_quality_high_issues`**: o *new code period* é `PREVIOUS_VERSION`, e o
   recorte do que é "novo" é decidido pelo servidor remoto. O refactor amplo pode fazer
   código já existente entrar na janela de código novo.
2. **A porta 5432 dentro do agente do CodeBuild.** Foi verificada em 55432 no host local.
3. **O tempo de boot do Postgres sob a carga do agente** — a espera é de até 60 s.

Se o banco não subir, o build **não cai**: a cobertura vira parcial com aviso explícito no
log, e o gate reprova por `coverage` como reprovava antes. Esse caminho foi exercitado de
verdade — o `docker pull` falhou numa das tentativas e a degradação aconteceu como
desenhada.

## 7. Limpeza pendente do ambiente local

- container `pg-personas-test` (porta 55432) — descartável, pode remover
- banco `personas_quali_probe` no `aira-postgres` — criado nesta sessão, descartável
- projeto `probe-personas-overall` no SonarQube local — descartável
