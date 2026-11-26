# Consciência de marca: o valor é da persona e varia na amostra (item 9)

Base: origin/develop fac80615f

Caminhos abreviados:
- API: `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/`
- Layer: `apps/microservices/layers/aira-persona-domain-layer/python/`
- Front: `apps/web/src/`
- Testes da API: `apps/api-personas-sinteticas-quali/tests/unit/`
- Testes da layer: `apps/microservices/layers/aira-persona-domain-layer/tests/`

## Sintoma

Em amostras de 16 personas geradas em hml em 12/11, `nivel_consciencia_marca` saiu quase constante dentro do grupo: o mesmo valor em 15 de 16 numa amostra e em 16 de 16 em outra. A relação de cada persona com a marca é um dos eixos que a amostra precisa cobrir, e com o valor constante ela não aparece: a ficha, o PDF e a entrevista tratam todas as personas como se usassem a marca do mesmo jeito.

O campo fica. A correção é fazer o valor sair de cada persona e variar dentro da amostra.

## O que o código mostra

**A linha `camada_psicografica.py:2010` não é a que gera o campo.** Ela está em `extrair_conhecimento` (`:1989-2030`), uma etapa legada que só roda via `construir_identidade_completa` (`:2506`, chamada em `:2537`). Os chamadores desta, `GeradorPersonas.gerar_personas` (`gerador_personas.py:1141`, chama em `:1162`) e `processar_entrada_pesquisa` (`:2413`), não têm chamador. A layer nem tem `extrair_conhecimento`.

**O campo sai da etapa de conhecimento, persona a persona.**
- API: `application/persona_generation.py:226-237` chama `gerar_conhecimento_e_ignorancia` (`application/geracao/camada_psicografica.py:2175-2282`).
- Lambda: `persona_worker.py:133-135` chama a mesma função da layer (`camada_psicografica.py:722-832`). O texto do prompt é idêntico nas duas cópias.
- O prompt dessa etapa não fala do campo. Ele só existe no schema: API `application/geracao/schemas_v3.py:562`, `nivel_consciencia_marca: Literal["Usuário frequente", "Casual", "Não usuário"]`, sem `description`; layer `schemas_personas.py:134`, igual.
- Cada persona passa por essa etapa isolada, depois do fan-out. Nenhuma chamada vê as outras personas da amostra.

**Por isso o valor sai constante.** O modelo preenche um campo obrigatório que só tem nome e três opções, sem definição e sem ver a amostra. A pista que ele tem é o carimbo do grupo no perfil, que vai inteiro no prompt (`camada_psicografica.py:2197`, `Perfil da Persona: {persona_json}`; o `json.dumps` está em `:2182`): `contexto_produto_servico`, `perfil_grupo`, `resumo_grupo` e `nome_grupo` (API `gerador_personas.py:1043-1052`; layer `gerador_personas.py:677-686`). Quando a definição do grupo fala da relação com a marca, o modelo repete essa relação em todas as personas.

**Onde a amostra existe inteira.** A Fase 2 gera o lote numa chamada só (`_gerar_lote`, `gerador_personas.py:1111`; layer `:653`), com `PersonaIndividualV3` (`schemas_v3.py:442`; layer `gerador_personas.py:90`) por persona. É o único ponto em que o modelo vê todas as personas juntas e pode distribuir um eixo entre elas.

**Conferir o fallback.** "Casual" é também o valor do fallback da etapa (API `:2274`; layer `:823`). Uma amostra com 16 de 16 em "Casual" pode ser escolha do modelo ou fallback; o log "ConhecimentoEIgnorancia fallback" da geração separa os dois.

**Quem lê o campo.** Nada muda para eles: o campo continua no mesmo lugar do dado da persona.
- API: `domain/persona_dados.py:504` (`conscienciaMarca` no detalhe), `application/geracao/schemas_v3.py:744` (`ConhecimentoDetalhe.conscienciaMarca`), `camada_psicografica.py:885-886` e `:1293` (prompt de simulação, "Consciência de marca: X"; remontado na entrevista, `application/entrevista_service.py:284`, `:318`).
- Layer: `camada_psicografica.py:1169` e `:1432-1433`.
- Front: `features/users/types.ts:113`, `components/shared/PersonaProfileSections.tsx:211-214`, `components/shared/PersonaSectionEditModal.tsx:252-253`, `hooks/use-persona-editing.ts:88`, `lib/export-persona.ts:188`, `features/workspaces/services/artifact-service.ts:166`.

**Teste de paridade.** Não existe para `schemas_v3.py` × `schemas_personas.py` nem para a camada. Os que existem cobrem a Fase 2 (`test_briefing_na_geracao.py:548`, `:554`, `:561`, `:606`) e `coerencia_perfil.py` (`test_coerencia_local_ocupacao.py:279`, `:295`).

## Crítica

1. **Só a definição não basta.** Com uma descrição no schema e uma frase no prompt da etapa de conhecimento, cada persona continua decidida sozinha. O modelo melhora o significado do valor, mas a amostra tende a sair concentrada no valor mais provável para o grupo.
2. **A decisão tem de ir para onde a amostra existe.** Na Fase 2, o modelo escreve as 16 personas na mesma resposta e pode cobrir os três níveis de acordo com a narrativa de cada uma. A etapa de conhecimento passa a copiar o valor do perfil, em vez de decidi-lo de novo.
3. **O valor é uso, não pertencimento.** Ser cliente ou conhecer a marca não quer dizer usar com frequência. A definição precisa dizer isso, senão o grupo definido pela relação com a marca repete a mesma resposta.
4. **A marca vem do briefing.** A referência do campo é a marca ou o produto de `contexto_produto_servico`. Quando o briefing não nomeia marca nenhuma, o campo fala da categoria do produto.
5. **Quando o operador quiser fixar a distribuição**, ele usa um chip do grupo com percentuais, como em qualquer outro eixo da amostra. Isso não exige código novo e não substitui o campo: o campo segue existindo para todo grupo.
6. **Persona antiga e preview antigo.** Não têm o valor no perfil. A etapa de conhecimento cai no comportamento de hoje só nesse caso.

## Correção

### 1. O campo entra na Fase 2, com definição (as duas cópias)

API `application/geracao/schemas_v3.py`, `PersonaIndividualV3` (`:442`); layer `gerador_personas.py:90`. Mesmo texto nas duas:

```python
class PersonaIndividualV3(BaseModel):
    demografia: DemografiaIndividualV3
    atributos_comportamentais: List[AtributoPersonaV3]
    narrativa: NarrativaV3
    nivel_consciencia_marca: Literal["Usuário frequente", "Casual", "Não usuário"] = Field(
        ...,
        description="Quanto esta persona usa, no dia a dia, a marca ou o produto de "
                    "contexto_produto_servico (ou a categoria, se o briefing não nomear marca). "
                    "É uso, não pertencimento: conhecer ou ser cliente não quer dizer usar com frequência.",
    )
    b2b: B2BPersonaV3 = Field(..., description="Dados B2B. Preencher com 'N/A' se B2C.")
    justificativa: str = Field(..., description="Por que detém esse conhecimento.")
```

O campo vem depois da `narrativa`, para sair dela.

### 2. Diretriz da Fase 2 (as duas cópias, mesmo texto)

Nas diretrizes do prompt da Fase 2 (API `gerador_personas.py:322-324`; layer `:350-352`), acrescentar:

> Consciência de marca: `nivel_consciencia_marca` diz quanto cada persona usa, no dia a dia, a marca ou o produto descrito no contexto do produto. Decida pela narrativa e pelos atributos de cada persona (canais, frequência, o que ela resolve ali). Na amostra, as personas não precisam ter o mesmo nível: distribua os níveis de acordo com o perfil de cada uma, e não repita a regra que define o grupo.

O teste `test_paridade_do_prompt_da_fase2_com_a_layer` (`test_briefing_na_geracao.py:548`) segura as duas cópias iguais.

### 3. A etapa de conhecimento copia o valor do perfil (as duas cópias)

- Schema da etapa: API `schemas_v3.py:562` e layer `schemas_personas.py:134`. Tirar `nivel_consciencia_marca` de `AnaliseConhecimentoV3`: o modelo não decide mais o campo nessa etapa.
- Depois da chamada, em `gerar_conhecimento_e_ignorancia` (API `camada_psicografica.py:2175-2282`; layer `:722-832`), gravar o valor do perfil no resultado:

```python
nivel = perfil.get("nivel_consciencia_marca")
saida["conhecimento"]["nivel_consciencia_marca"] = nivel if nivel in NIVEIS_MARCA else "Casual"
```

- O "Casual" fica só como reserva, para perfil sem o valor (persona e preview antigos). É o mesmo valor do fallback de hoje (API `:2274`; layer `:823`).
- `_perfil_v3_para_flat` (API `gerador_personas.py:996-1012`; layer `:629-646`) precisa levar `nivel_consciencia_marca` da persona da Fase 2 para o perfil achatado. Conferir na hora: hoje ele copia a `demografia` inteira e campos soltos; o campo novo fica fora da `demografia`.

### 4. Correção de aderência (as duas cópias)

Na validação de aderência da Fase 2, valor ausente ou fora das três opções vira "Casual" e entra no relatório, como os outros campos corrigidos. A distribuição não é imposta pela correção: ela só preenche o que faltou.

### 5. Leitura e front

Nada muda. `persona_dados.py:504`, o prompt de simulação e os leitores do front continuam lendo o mesmo campo. Opcional, à parte: `artifact-service.ts:166` monta "Consciência de marca: ${c.conscienciaMarca}" sem conferir o valor; sem o valor, imprime "null": `conscienciaMarca` é `Optional[str] = None` (`schemas_v3.py:744`) e a API manda `null` (os `goldens/detalhe_*.json` têm `"conscienciaMarca": null`). Vale a mesma guarda que o `export-persona.ts:18-21` já tem.

## Testes

Sem LLM, com os falsos que já existem (`_LLM` em `test_ocean_escala_e_atribuicao.py:33-44` na API; `_ClientSemResponses` na layer; o LLM falso da Fase 2 em `test_briefing_na_geracao.py:561-583`).

API:
```python
def test_fase2_pede_consciencia_de_marca_depois_da_narrativa():
    from personas_sinteticas_quali.application.geracao.schemas_v3 import PersonaIndividualV3
    campos = list(PersonaIndividualV3.model_fields)
    assert campos.index("nivel_consciencia_marca") > campos.index("narrativa")
    descricao = PersonaIndividualV3.model_fields["nivel_consciencia_marca"].description
    assert "contexto_produto_servico" in descricao and "não pertencimento" in descricao


def test_prompt_da_fase2_manda_distribuir_na_amostra():
    prompt = _prompt_da_fase2()  # o mesmo helper dos testes de paridade da Fase 2
    assert "nivel_consciencia_marca" in prompt
    assert "não repita a regra que define o grupo" in prompt


def test_conhecimento_copia_o_nivel_do_perfil():
    saida = asyncio.run(
        cp.CamadaPsicografica(_LLM()).gerar_conhecimento_e_ignorancia({"nivel_consciencia_marca": "Não usuário"})
    )
    assert saida["conhecimento"]["nivel_consciencia_marca"] == "Não usuário"


def test_conhecimento_sem_nivel_no_perfil_usa_a_reserva():
    saida = asyncio.run(cp.CamadaPsicografica(_LLM()).gerar_conhecimento_e_ignorancia({}))
    assert saida["conhecimento"]["nivel_consciencia_marca"] == "Casual"


def test_schema_do_conhecimento_nao_decide_mais_o_campo():
    from personas_sinteticas_quali.application.geracao.schemas_v3 import AnaliseConhecimentoV3
    assert "nivel_consciencia_marca" not in AnaliseConhecimentoV3.model_fields


def test_aderencia_preenche_nivel_ausente_e_registra():
    # no padrão de test_valor_comportamental_com_porcentagem_da_llm_e_recopiado_limpo
    ...  # persona sem o campo → "Casual" e uma linha no relatório
```

Layer: os mesmos, em `test_camada_psicografica_etapas.py` e `tests/test_gerador_personas.py`.

Paridade nova, na API: carregar os schemas da layer por caminho e comparar `PersonaIndividualV3.model_json_schema()` e `AnaliseConhecimentoV3.model_json_schema()` das duas cópias. O mesmo arquivo (`test_paridade_camada_com_a_layer.py`) atende os itens 3 e 4.

Fixtures: as que constroem `PersonaIndividualV3` ganham o campo (`test_gerador_perfis_retry.py:24-37`, `test_briefing_na_geracao.py:289-292`, layer `tests/test_gerador_personas.py:30-41`). A fixture de conhecimento da layer (`test_camada_psicografica_etapas.py:98`) pode manter a chave: o pydantic ignora chave extra.

## Aceite

Unitário (bloqueia o merge):
- Testes acima verdes na API e na layer. Paridade do prompt da Fase 2 e dos schemas verde.

Na regeneração de um grupo de 16:
- Nenhum nível em mais de 12 de 16, a menos que um chip do grupo fixe a distribuição.
- O nível de cada persona bate com o uso descrito na narrativa, conferido em 4 fichas.
- O campo segue na ficha, no PDF e no prompt de simulação, como hoje.
- Persona antiga: ficha, PDF e entrevista seguem com o valor salvo.
