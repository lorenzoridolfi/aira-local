# Estilo de decisão, risco e Schwartz saem do OCEAN (item 3)

Base: mac-origin/develop fac80615f

Caminhos abreviados:
- API: `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/`
- Layer: `apps/microservices/layers/aira-persona-domain-layer/python/`
- Testes da API: `apps/api-personas-sinteticas-quali/tests/unit/`
- Testes da layer: `apps/microservices/layers/aira-persona-domain-layer/tests/`

## Sintoma

Amostras geradas em hml em 12/11:
- Numa amostra de 16 personas, o estilo é "Maximizador" se e só se Conscienciosidade ≥ 8 (16/16). O risco é "Média" se e só se Abertura ≥ 6 (16/16).
- Em outra amostra, a regra do estilo vale em 13/16, porque a Conscienciosidade sai entre 8 e 9 nas 16.
- Schwartz: Segurança 16/16 e Conformidade 15/16 nas duas amostras.
- Causa provável: o prompt da etapa combinada manda derivar estilo e risco do OCEAN (API `camada_psicografica.py:2089`, `:2091`; layer `:636`, `:638`).
- Proposta: estilo e risco saem do que a persona faz na categoria do briefing, OCEAN só desempata; pedir no `analise_sintese` um trecho que justifique estilo e risco; Schwartz sem o exemplo literal, a partir dos valores centrais e anti-valores da própria etapa.

## O que o código mostra

**Fluxo.** Uma chamada só gera OCEAN, decisão, Schwartz e axiomas.
- API: `persona_generation.py:212-224` chama `gerar_personalidade_e_axiomas(perfil_acc, big_five)`.
- Lambda: `persona_worker.py:124-131` (layer), mesma chamada.
- O `big_five` sorteado só vale no fallback (API `camada_psicografica.py:2155-2160`).

**Prompt.** API `camada_psicografica.py:2036-2141`, layer `camada_psicografica.py:581-688` (o resto até `:720` é o try e o fallback). O texto é idêntico nas duas cópias. O diff do prompt só mostra `async`, o import do schema e uma linha a mais na docstring da layer (`:593-594`); no fallback, `LABEL_MEDIA` (API `:2162`) contra `"Média"` (layer `:709`).

| Linha citada | Confere? | Texto |
|---|---|---|
| API `:2089`, layer `:636` | sim | "Tomada de Decisão: Use Conscienciosidade para definir se a persona é Maximizadora ou Satisfeita. Use Neuroticismo (estabilidade emocional) para calibrar a tolerancia_risco." |
| API `:2091`, layer `:638` | sim | "Valores de Schwartz: Selecione valores que sejam coerentes com o Big Five atribuído (ex: Conformidade para Conscienciosidade alta/Abertura baixa; Estimulação para Abertura alta)." |

**A causa do estilo é a real. A do risco, só em parte.** O prompt amarra o risco ao Neuroticismo, mas o sintoma segue a Abertura. A linha `:2089` não explica o corte em Abertura ≥ 6. Hipóteses, sem prova no código: o modelo usa Abertura ("busca de novidade", `:2067`) como proxy de risco, ou herda o exemplo "Estimulação para Abertura alta" da `:2091`. Vale conferir o Neuroticismo dos 16 cards. Se ele não separa o risco, tirar só a frase do Neuroticismo não quebra a regra. O texto novo precisa dizer que nenhum traço decide o risco.

**Ordem de geração.** No OpenAI/Azure a saída é JSON schema strict (`_strict_response_format`, `adapters/llm/openai_client.py:172-195`, usado em `:545`): o modelo escreve os campos na ordem do schema. No LiteLLM (`adapters/llm/litellm_http.py:96-105`, escolhido por `LLM_PROVIDER=litellm`, `config.py:146-156`) vai o schema do pydantic sem `strict`: a ordem e o `required` não são garantidos pelo provedor.
- `RespostaPsicologicaV3` (API `schemas_v3.py:527-532`; layer `schemas_personas.py:96-101`): `ocean_big_five` → `estilo_comunicacao` → `tomada_decisao` → `valores_schwartz` → `analise_sintese`.
- Os números do OCEAN saem primeiro. Estilo e risco saem logo depois, com a instrução de derivá-los dos números. O trecho que justifica cada traço só sai no fim.
- `PersonalidadeEAxiomasV3` (API `schemas_v3.py:546-548`; layer `schemas_personas.py:115`): `personalidade` vem antes de `axiomas`. Logo `valores_schwartz` é escrito antes de `valores_centrais` e `anti_valores` (`VisaoMundoV3`, API `schemas_v3.py:535-543`).

**O trecho no `analise_sintese` existe, mas só para os traços.** API `camada_psicografica.py:2095-2101`, layer `:642-648`. Formato: cinco linhas, uma por traço, `Abertura (n/10): "trecho copiado literalmente da narrativa ou dos atributos"`, seguido do porquê. A descrição do campo repete isso (API `schemas_v3.py:532`; layer `schemas_personas.py:101`). Não há nada para estilo nem risco. Os testes do formato: `test_ocean_escala_e_atribuicao.py:63-74` (API) e `test_gerar_personalidade_e_axiomas_modelo_atribui_ocean_e_grava_origem` (layer, `test_camada_psicografica_etapas.py`).

**Quem lê.** `domain/persona_dados.py:478-482` (`estiloDecisao`, `toleranciaRisco`, `racionalidade`, `valoresSchwartz` da ficha). No prompt de simulação, `_bloco_personalidade` (API `camada_psicografica.py:735-746`; layer `:1149`, `:1316-1324` e `:1325-1326`) lê chaves fixas. Uma chave nova em `tomada_decisao` não aparece na ficha nem no prompt.

**Código morto parecido.** `extrair_personalidade` (API `:1876-1929`, "coerente com OCEAN" em `:1909`) só roda via `construir_identidade_completa` (`:2506`). Quem chama esta é `GeradorPersonas.gerar_personas` (`gerador_personas.py:1141`, chamada em `:1162`) e `CamadaPsicografica.processar_entrada_pesquisa` (`camada_psicografica.py:2413`), e nenhum dos dois tem chamador. Não é o caminho que gera as personas hoje.

**Teste de paridade.** Não existe para `camada_psicografica.py` nem para `schemas_v3.py`. Os testes de paridade que existem:
- `test_briefing_na_geracao.py:548` `test_paridade_do_prompt_da_fase2_com_a_layer`, `:554` `test_paridade_das_cotas_com_a_layer`, `:561` `test_layer_e_api_chamam_a_llm_com_o_mesmo_prompt`, `:606` `test_faixa_etaria_paridade_layer`. Cobrem só `gerador_personas.py` (Fase 2).
- `test_coerencia_local_ocupacao.py:279` `test_modulo_identico_na_layer` (compara `coerencia_perfil.py` byte a byte) e `:295` `test_layer_corrige_igual_a_api`.
- O commit do OCEAN (`61a700c5a`) mexeu nas duas cópias com testes espelhados, um de cada lado, sem paridade.

## Crítica

1. **Trocar o OCEAN pelo chip pode só trocar o viés.** Se o estilo sai do atributo comportamental, ele vira função do chip: "Pesquisa preço em três lojas antes de comprar" vira Maximizador em 100% dos casos. Isso é coerente, mas a regra continua explicando 16/16, agora por um chip. E os chips saem por cota, às vezes em par contraditório (item 7: 10 de 16 fichas numa das amostras). Com chip contraditório, o estilo fica arbitrário. Proposta: o estilo exige duas fontes (narrativa e chip, ou renda e chip). O aceite mede o OCEAN, não o chip. O item 3 só dá resultado limpo depois do item 7.
2. **Justificar no `analise_sintese` é racionalizar depois.** O campo é o último do objeto. Quando o modelo escreve o trecho, estilo e risco já estão decididos. A evidência tem de vir antes dos rótulos: um campo `evidencia` como primeira chave de `tomada_decisao`.
3. **Schwartz a partir dos valores centrais não funciona como está.** Os axiomas são escritos depois. Duas saídas: (a) Schwartz sai da narrativa e dos atributos, que já estão na entrada; (b) inverter a raiz para `axiomas` antes de `personalidade`. A (b) muda o contexto do OCEAN, que acabou de ser validado, e contradiz a `:2125` ("coerentes com os scores de personalidade atribuídos no Bloco 1"). Recomendo a (a).
4. **Segurança em 16/16 pode ser real.** Nos estudos de Schwartz, os valores de conservação (Segurança, Conformidade, Tradição) sobem com a idade. Com 3 a 5 valores escolhidos entre 10, Segurança em todas as personas de um grupo de idade mais alta não prova defeito. O defeito é a lista igual e a Conformidade amarrada à Conscienciosidade. O aceite deve olhar a ordem e o primeiro valor, não a presença de Segurança.
5. **"Nenhuma regra explica 16/16" com n = 16 tem ruído.** Se só 2 personas são Maximizadoras, um corte separa 16/16 por acaso. Só conte a regra quando cada rótulo tiver pelo menos 4 personas; abaixo disso, reporte a distribuição.
6. **A persona é gerada isolada.** Pedir "não repita a lista padrão" não resolve a uniformidade do grupo, porque nenhuma persona vê as outras. A repetição entre irmãs fica fora desta nota.
7. **Duas cópias sem paridade.** Prompt e schema mudam nos dois lugares e nenhum teste compara. É preciso um teste novo (ver Testes).

## Correção

### 1. Prompt da decisão (API `camada_psicografica.py:2089`; layer `camada_psicografica.py:636`)

Antes:
```
Tomada de Decisão: Use Conscienciosidade para definir se a persona é Maximizadora ou Satisfeita. Use Neuroticismo (estabilidade emocional) para calibrar a tolerancia_risco.
```

Depois:
```
Tomada de Decisão: tomada_decisao descreve como a persona decide diante do produto, do serviço ou da categoria de contexto_produto_servico, não o Big Five. Preencha primeiro tomada_decisao.evidencia com um ou dois trechos copiados literalmente da narrativa, dos atributos_comportamentais ou dos dados do perfil que mostrem uma decisão real nessa categoria: o que ela compara, a quem pergunta, quanto tempo leva, o que já arriscou, trocou ou perdeu. estilo, tolerancia_risco, nivel_paciencia e racionalidade saem desses trechos.
- Maximizador pesquisa e compara opções antes de decidir. Satisfeito para na primeira opção aceitável ou entrega a escolha a outra pessoa.
- tolerancia_risco sai do que ela já fez nessa categoria quando havia custo ou incerteza: trocar de marca, fornecedor ou canal, experimentar o que é novo, pagar mais para ganhar algo, aceitar um resultado incerto.
- Não traga dinheiro, investimento ou banco para a decisão se o briefing não for sobre isso.
- Nenhum traço decide esses campos sozinho. Conscienciosidade alta não implica Maximizador; Abertura alta não implica risco maior; Neuroticismo alto não implica risco menor. O Big Five só desempata quando os trechos não decidem.
- Se os atributos se contradizem, use a narrativa.
```

### 2. Prompt de Schwartz (API `camada_psicografica.py:2091`; layer `camada_psicografica.py:638`)

Antes:
```
Valores de Schwartz: Selecione valores que sejam coerentes com o Big Five atribuído (ex: Conformidade para Conscienciosidade alta/Abertura baixa; Estimulação para Abertura alta).
```

Depois:
```
Valores de Schwartz: escolha de 3 a 5 entre Autodireção, Estimulação, Hedonismo, Realização, Poder, Segurança, Conformidade, Tradição, Benevolência e Universalismo, em ordem de prioridade para esta persona. Cada valor precisa de apoio num episódio da narrativa ou num atributo: o que ela protege, o que a irrita, a quem obedece, a quem ajuda. Não derive os valores do Big Five. A idade sozinha não decide a lista: duas pessoas da mesma faixa etária podem ter prioridades diferentes.
```

A lista dos dez nomes fixa a grafia, que hoje varia. Se preferirem não listar, tirem a primeira frase e mantenham o resto.

### 3. Schema: evidência antes dos rótulos

API `schemas_v3.py:512-516` e layer `schemas_personas.py:81-85`:

```python
class TomadaDecisaoV3(BaseModel):
    evidencia: List[str] = Field(
        ...,
        description="1 ou 2 trechos copiados literalmente da narrativa, dos atributos ou dos dados do perfil "
                    "que mostram como a persona decide na categoria do briefing. Vem antes dos rótulos.",
    )
    tolerancia_risco: Literal["Alta", "Média", "Baixa"]
    nivel_paciencia: Literal["Alta", "Média", "Baixa"]
    estilo: Literal["Maximizador", "Satisfeito"]
    racionalidade: Literal["Racional", "Intuitivo", "Misto"]
```

- O campo é obrigatório e sem default: o modo strict exige todas as chaves em `required`.
- No LiteLLM, que não é strict, uma resposta sem `evidencia` falha no `model_validate`, a chamada inteira cai no fallback (API `:2155`, layer `:702`) e a persona perde o OCEAN do modelo (`ocean_origem = "sorteio"`). Antes de subir, conferir qual provedor o hml e a produção usam; no LiteLLM, validar `evidencia` com tolerância ou logar quantas vezes o fallback dispara.
- O conjunto de campos de `personalidade` não muda, então `test_schema_tem_a_mesma_estrutura` (`test_ocean_escala_e_atribuicao.py:85-89`) continua verde.
- Fallback: acrescentar `"evidencia": []` em `tomada_decisao` (API `camada_psicografica.py:2162`; layer `camada_psicografica.py:709`).
- `persona_dados.py:478-482` lê chaves fixas e ignora a nova. Se quiserem a evidência na ficha, é outro pedido.

### 4. Fixtures que quebram com o campo obrigatório

- API `test_ocean_escala_e_atribuicao.py` (`_RESPOSTA` em `:15`, chave `tomada_decisao` em `:20`): acrescentar `"evidencia": ["confere tudo na calculadora"]`. Sem isso o `model_validate` falha e o teste cai no fallback.
- Layer `test_camada_psicografica_etapas.py` (`_PERSONALIDADE_AXIOMAS_JSON` em `:73`, `tomada_decisao` em `:77`): idem.
- Os dicionários de `test_persona_detalhe_caracterizacao.py:73`, `test_prompt_simulacao_caracterizacao.py:122` e `test_roteiro_caracterizacao.py:127` não passam pelo schema e não mudam.
- `test_camada_engine.py:46` usa o `TomadaDecisao` legado (`schemas_v3.py:178`), que não muda.

### 5. Opcional

Apagar ou alinhar `extrair_personalidade` (`:1909`). Não roda, mas confunde quem procura a regra.

## Testes

Todos sem LLM, com o falso que já existe (`_LLM` em `test_ocean_escala_e_atribuicao.py:33-44`; `_ClientSemResponses` na layer).

**API, em `test_ocean_escala_e_atribuicao.py`:**
```python
def test_prompt_nao_amarra_decisao_nem_schwartz_ao_ocean():
    llm = _LLM()
    asyncio.run(cp.CamadaPsicografica(llm).gerar_personalidade_e_axiomas(_perfil(), _SORTEIO))
    prompt = "\n".join(m["content"] for m in llm.chamadas[0])
    assert "Use Conscienciosidade para definir" not in prompt
    assert "calibrar a tolerancia_risco" not in prompt
    assert "Conformidade para Conscienciosidade alta" not in prompt
    assert "Preencha primeiro tomada_decisao.evidencia" in prompt
    assert "decide sobre dinheiro" not in prompt
    assert "contexto_produto_servico" in prompt
    assert "Não derive os valores do Big Five" in prompt


def test_evidencia_e_a_primeira_chave_da_decisao():
    from personas_sinteticas_quali.application.geracao.schemas_v3 import TomadaDecisaoV3
    assert list(TomadaDecisaoV3.model_fields)[0] == "evidencia"
    assert list(TomadaDecisaoV3.model_json_schema()["properties"])[0] == "evidencia"
    assert "evidencia" in TomadaDecisaoV3.model_json_schema()["required"]


def test_fallback_traz_evidencia_vazia():
    saida = asyncio.run(
        cp.CamadaPsicografica(_LLM(falha=True)).gerar_personalidade_e_axiomas(_perfil(), _SORTEIO)
    )
    assert saida["personalidade"]["tomada_decisao"]["evidencia"] == []
```

**Layer, em `test_camada_psicografica_etapas.py`:** os mesmos três, com `client.chat.completions.create.call_args.kwargs["messages"]`.

**Paridade nova, na API** (arquivo novo, por exemplo `test_paridade_camada_com_a_layer.py`). Carrega a layer por caminho, como `test_briefing_na_geracao.py:521-532`. A pasta da layer entra no `sys.path` porque a camada importa `llm_provider` e `schemas_personas` pelo nome.
```python
def test_prompt_de_personalidade_igual_na_layer(camada_layer):
    llm_api = _LLM()
    asyncio.run(cp.CamadaPsicografica(llm_api).gerar_personalidade_e_axiomas(_perfil(), _SORTEIO))

    capturado = []
    cam = camada_layer.CamadaPsicografica(client=MagicMock(), model="x")
    cam._llm_structured = lambda *, messages, response_model, temperature=None: (
        capturado.append(messages) or response_model.model_validate(_RESPOSTA)
    )
    cam.gerar_personalidade_e_axiomas(_perfil(), _SORTEIO)

    assert llm_api.chamadas[0] == capturado[0]


def test_schema_da_decisao_igual_na_layer(schemas_layer):
    from personas_sinteticas_quali.application.geracao.schemas_v3 import TomadaDecisaoV3
    assert TomadaDecisaoV3.model_json_schema() == schemas_layer.TomadaDecisaoV3.model_json_schema()
```
Confirmar a assinatura de `_llm_structured` na layer (`camada_psicografica.py:356`) antes de escrever o stub.

**Conferência do aceite, testável sem LLM.** Uma função pura que roda sobre os JSONs das personas. Mora num helper de teste do repositório (por exemplo `tests/unit/helpers/regras_de_corte.py`).
```python
def corte_unico(pares, minimo_por_rotulo=4):
    """pares: [(valor_do_traco, rotulo)]. Devolve o limiar que separa os dois rótulos
    sem erro, ou None. Só avalia quando cada rótulo tem pelo menos `minimo_por_rotulo`."""
    rotulos = {r for _, r in pares}
    if len(rotulos) != 2 or min(sum(1 for _, r in pares if r == x) for x in rotulos) < minimo_por_rotulo:
        return None
    for t in sorted({v for v, _ in pares}):
        acima = {r for v, r in pares if v >= t}
        abaixo = {r for v, r in pares if v < t}
        if len(acima) == 1 and len(abaixo) == 1 and acima != abaixo:
            return t
    return None
```
Teste: com 16 pares (Conscienciosidade, estilo) em que o estilo é Maximizador se e só se Conscienciosidade ≥ 8, e pelo menos 4 de cada rótulo, `corte_unico` devolve 8; com uma lista embaralhada, devolve `None`.

## Aceite

Unitário (bloqueia o merge):
- Os três testes novos verdes na API e na layer.
- Paridade de prompt e de schema verde.
- Suítes atuais verdes, com as duas fixtures atualizadas.

Na regeneração de um grupo de 16 (e, para conferir que a regra não depende do setor, também de um grupo de briefing fora de finanças):
- Para estilo e para risco, `corte_unico` devolve `None` em cada um dos cinco traços.
- `tomada_decisao.evidencia` preenchida em 16/16. Cada trecho aparece por substring na narrativa, nos atributos ou na renda da própria persona.
- Conformidade em menos de 12 de 16. O primeiro valor de Schwartz é o mesmo em no máximo 8 de 16. Segurança alta não é defeito num grupo de idade mais alta (ver Crítica, ponto 4).
- No grupo fora de finanças, nenhuma `tomada_decisao.evidencia` fala de dinheiro, investimento ou banco sem que a narrativa fale.
- Conscienciosidade com pelo menos 3 valores distintos no grupo.
- Leitura manual de 4 fichas: o estilo não contradiz a evidência citada.
