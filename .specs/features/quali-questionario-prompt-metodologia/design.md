# Design — Enriquecer o prompt de geração do questionário (metodologia v2)

**Feature:** `quali-questionario-prompt-metodologia`
**Status:** Aguardando aprovação para Execute
**Cobre:** QPROMPT-01..05 (ver `spec.md`)

## Visão geral

Esta feature **não muda arquitetura**: mantém rota, schema, provider, auth e contrato do
frontend. A única mudança de produção é o **conteúdo do prompt** (`SYSTEM` + `_montar_user_prompt`)
em `services/questionario.py`. O `design.md` existe aqui apenas para fixar o **texto exato do
prompt** e as duas interpretações em aberto antes do Execute.

```
ObjectivesStep "Criar questionário" (inalterado)
   ▼
POST /personas/questionarios/gerar (inalterado)
   ▼
services/questionario.gerar_questionario(objetivo, grupo_nome, contexto, provider)   ← ÚNICA mudança: o prompt
   │ make_camada(provider) → _llm_structured(messages, RoteiroEstruturadoInput)       (inalterado)
   ▼
RoteiroEstruturadoInput { blocos: [{ titulo_bloco, perguntas[] }] }                   (schema inalterado)
```

## Metodologia destilada (das fontes de referência)

Padrão observado nos roteiros reais (`metodologia_testes/perguntas_GC.json`, `perguntas_ML.json`,
`perguntas_RB_REDUX.json`) — estrutura de **funil**:

1. **Aquecimento / Empatização** (1 bloco, ~3–6 perguntas): apresentação, rotina, rapport. Começa
   amplo e leve, antes de entrar no tema.
2. **Exploração principal** (vários blocos temáticos, ~4–12 perguntas cada): o miolo, com blocos
   **derivados do objetivo da pesquisa** — cada bloco aprofunda uma faceta (ex.: rotina, hábitos
   de consumo, relação com a marca, desafios recentes).
3. **Encerramento** (1 bloco, ~1–8 perguntas): fechamento. Frequentemente **projetivo** — completar
   frases ("X era… / X é… / X deveria ser…", estilo "Jogo de Palavras") para captar percepção e
   projeção de forma indireta.

Princípios transversais (válidos para **elaboração de perguntas**, não para resposta):

- **Linguagem leiga:** sem jargão corporativo/UX/acadêmico (evitar "jornada", "dor", "otimizar",
  "engajamento", "fricção" etc.). Perguntas como o entrevistado fala no dia a dia.
- **Abertas e não-indutoras:** privilegiar "como", "conte", "descreva", "o que", "por quê". Evitar
  sim/não e perguntas que embutem a resposta esperada ou oferecem alternativas enviesadas.
- **Ancoragem em experiência concreta:** pedir histórias, exemplos e momentos específicos do
  cotidiano, não opiniões abstratas.
- **Um tema por pergunta:** evitar perguntas duplas/empilhadas.

> ⚠️ **Não** transplantar `_REGRAS_INVARIANTES` de `generate_interview_responses_v2.py` — aquilo
> governa a **persona respondendo** (oralidade, fillers, anti-IA), não a geração de perguntas.

## Interpretações resolvidas (defaults adotados)

1. **Bloco projetivo de fechamento:** incluído **quando fizer sentido** para o objetivo (não
   obrigatório em 100% dos casos). O prompt instrui a considerá-lo, sem forçar.
2. **Quantidade:** **faixa-guia flexível** — tipicamente 4–7 blocos; perguntas por bloco conforme a
   profundidade do tema (curto no aquecimento/fechamento, mais longo na exploração principal).
   Prioriza profundidade sobre número fixo.

## Prompt proposto — `services/questionario.py`

### Constante `SYSTEM` (substitui a atual)

```python
SYSTEM = (
    "Você é um especialista em pesquisa qualitativa que projeta roteiros de entrevista em "
    "profundidade. A partir de um objetivo de pesquisa, elabore um roteiro organizado em blocos "
    "temáticos, seguindo uma estrutura de funil:\n"
    "1. Um bloco de aquecimento/empatização — apresentação, rotina e rapport, começando amplo e leve.\n"
    "2. Blocos de exploração principal — derivados diretamente do objetivo, cada um aprofundando "
    "uma faceta distinta do tema.\n"
    "3. Um bloco de encerramento — fechamento; quando fizer sentido para o objetivo, use um formato "
    "projetivo de completar frases (ex.: 'X era… / X é… / X deveria ser…') para captar percepção "
    "de forma indireta.\n\n"
    "Princípios obrigatórios para as perguntas:\n"
    "- Perguntas abertas e não-indutoras: prefira 'como', 'conte', 'descreva', 'o que', 'por quê'; "
    "evite perguntas de sim/não e perguntas que já embutam a resposta esperada ou ofereçam "
    "alternativas enviesadas.\n"
    "- Linguagem leiga, do dia a dia: sem jargão corporativo, de UX ou acadêmico "
    "(evite termos como 'jornada', 'dor', 'otimizar', 'engajamento', 'fricção').\n"
    "- Ancore em experiência concreta: peça histórias, exemplos e momentos específicos do cotidiano, "
    "não opiniões abstratas.\n"
    "- Um tema por pergunta: nada de perguntas duplas ou empilhadas.\n\n"
    "Não inclua respostas, comentários ou instruções para o entrevistador — apenas os blocos e suas "
    "perguntas."
)
```

### Função `_montar_user_prompt` (substitui a atual)

```python
def _montar_user_prompt(
    objetivo: str,
    grupo_nome: Optional[str],
    contexto: Optional[List[str]],
) -> str:
    """Monta o prompt do usuário a partir do objetivo e dos hints opcionais."""
    partes = [f"OBJETIVO DA PESQUISA:\n{objetivo.strip()}"]
    if grupo_nome:
        partes.append(
            f"PÚBLICO/GRUPO ENTREVISTADO: {grupo_nome}\n"
            "Calibre o vocabulário e os exemplos das perguntas para a realidade desse público."
        )
    if contexto:
        partes.append(
            "MATERIAIS DE CONTEXTO (apenas referência de tema): " + ", ".join(contexto)
        )
    partes.append(
        "Gere o roteiro seguindo a estrutura de funil (aquecimento → exploração principal → "
        "encerramento). Use tipicamente de 4 a 7 blocos no total; a quantidade de perguntas por "
        "bloco deve acompanhar a profundidade do tema (mais curta no aquecimento e no encerramento, "
        "mais longa nos blocos de exploração principal). Dê a cada bloco um título curto e claro em "
        "'titulo_bloco' e liste apenas as perguntas em 'perguntas'."
    )
    return "\n\n".join(partes)
```

### Inalterado

`gerar_questionario(...)` (corpo), `routes/questionarios.py`, `schemas.py`
(`RoteiroEstruturadoInput`, `GerarQuestionarioPayload`), `infra/llm_client.py`,
`camada_psicografica._llm_structured`, e **todo o frontend**.

## Impacto em testes

`tests/test_questionario_service.py` — os asserts atuais validam a string literal `"3 a 6 blocos"`
e a ausência de `"PÚBLICO/GRUPO"`/`"MATERIAIS DE CONTEXTO"` quando ausentes. Atualizar para o novo
texto:

- `test_inclui_objetivo_e_instrucao`: trocar `assert "3 a 6 blocos" in prompt` por verificações do
  novo prompt — ex.: `assert "OBJETIVO DA PESQUISA:" in prompt`, `assert "funil" in prompt`,
  `assert "4 a 7 blocos" in prompt`. Manter os asserts de ausência de `"PÚBLICO/GRUPO"` e
  `"MATERIAIS DE CONTEXTO"` (continuam válidos — só aparecem quando há grupo/contexto).
- `test_inclui_grupo_e_contexto_quando_presentes`: o `assert "PÚBLICO/GRUPO: Jovens" in prompt`
  precisa virar `assert "PÚBLICO/GRUPO ENTREVISTADO: Jovens" in prompt` (novo rótulo). O assert de
  `"MATERIAIS DE CONTEXTO: a.pdf, b.json"` continua válido.
- `TestGerarQuestionario`: sem mudança (mocka `_llm_structured`; valida schema e roteamento das
  mensagens). `assert "Entender hábitos" in messages[1]["content"]` continua válido.

`test_questionario_route.py` e `test_questionario_schema.py`: **sem mudança** (mockam o service /
validam o schema, que não muda).

## Plano de execução (inline — escopo Medium)

1. **[BE]** Substituir `SYSTEM` e `_montar_user_prompt` em `services/questionario.py` pelos textos
   acima. (QPROMPT-01..03)
2. **[BE]** Atualizar `tests/test_questionario_service.py` conforme a seção acima.
3. **[Gate]** Rodar a suíte do app (`pytest`) — todos verdes; nenhuma regressão em rota/schema.
   (QPROMPT-04, QPROMPT-05)
4. **[UAT manual]** Chamar `/quali/setup` com um objetivo real e inspecionar o roteiro: confirmar
   funil, linguagem leiga e perguntas não-indutoras. (Success Criteria)

## Riscos / observações

- **Determinismo:** `_llm_structured` usa `temperature=0.0` (geração estável). Mantido — não faz
  parte do escopo mexer em temperatura.
- **Modelo:** default `gpt-4o` suporta structured output; o prompt mais longo não altera o contrato
  de saída. Sem novo custo de schema.
- **Sem `_REGRAS_INVARIANTES`:** reforçado para o executor não copiar regras de resposta.
</content>
