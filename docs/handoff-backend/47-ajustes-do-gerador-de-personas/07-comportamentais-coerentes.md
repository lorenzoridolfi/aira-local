# Comportamentais coerentes entre si e com o perfil

Base: mac-origin/develop fac80615f

Para: backend do gerador. Vale nas duas cópias: API (`apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/geracao/`) e layer (`apps/microservices/layers/aira-persona-domain-layer/python/`). No hml o caminho é o assíncrono, então a cópia que gerou as amostras é a da layer, chamada por `apps/microservices/persona/aira-persona-orchestration/src/handler.py:117`.

## Sintoma

- Numa amostra de 16 personas gerada em hml em 12/11, 4 de 5 atributos saem em cota exata (4/4/4/4 ou 4/3/3/3/3) e 10 de 16 fichas têm um par que se contradiz.
- Causa: a Fase 2 pede "um valor concreto por persona" (`gerador_personas.py:324`) sem condicionar ao perfil; a correção determinística (`_tag_da_vez`) também não olha nada; a cota (DISTRIBUIÇÃO-ALVO ou `_tags_para_correcao`) decidiu atributo por atributo.
- Alteração: no prompt, comportamentais depois de renda e investimento; na correção, não criar par contraditório e listar os trocados; cota por combinação em vez de por coluna.

## O que o código mostra

Linhas citadas acima (API):

- `gerador_personas.py:324`: diretriz 3, "Mapeamento Comportamental". Confere. Na layer é `gerador_personas.py:352`. O texto é o mesmo nas duas (teste de paridade `test_paridade_do_prompt_da_fase2_com_a_layer`).
- `_tags_para_correcao` em `:213-217` (layer `:250`). Só cria `distribuicao` quando **todas** as tags têm "(NN%)". Sem porcentagem, `distribuicao` é `None`.
- `_tag_da_vez` em `:220-225` (layer `:257`). Com cota, `dist[i % len(dist)]`; sem cota, `tags[i % len(tags)]`.
- `montar_bloco_distribuicao` (DISTRIBUIÇÃO-ALVO) em `:228-248` (layer `:265`). Também só entra com porcentagem em todas as tags.
- Correção dos comportamentais: `_corrigir_comportamentais` em `:861-890`, chamada em `:944-945`. Na layer não há função: é o bloco inline `:526-549`.

O que a correção faz de fato:

- `:867-871`: indexa os comportamentais que a LLM devolveu por `_norm(a["id"])`. O `id` da persona vem da `chave` da LLM (`_perfil_v3_para_flat`, `:1004-1008`; na layer o achatamento é inline em `_gerar_lote`, `:628-647`). O `id` do atributo do grupo vem do chip (`apps/web/src/features/review/lib/map-chips-to-atributos.ts:51-55`).
- `_norm` (`:54-56`) tira acento, caixa e espaço das pontas. Não troca `-` nem espaço interno por `_`. Um chip `relacao-com-a-marca` nunca casa com a `chave` `relacao_com_a_marca`.
- `:881-888`: valor que casa é **mantido**. Valor ausente ou que não casa é trocado por `_tag_da_vez(tags, i)`.
- Ou seja, a correção nunca impõe cota a valor válido. A cota exata só aparece quando a correção troca quase tudo.

A assinatura da amostra é a da troca, não a da LLM:

- Sem porcentagem, `tags[i % 4]` dá 4/4/4/4 em 16 personas, e `tags[i % 5]` dá 4/3/3/3/3. É a distribuição medida.
- Pior: em dois atributos de 4 valores, a persona `i` recebe o valor de índice `i % 4` **nos dois**. As personas `i`, `i+4`, `i+8` e `i+12` ganham o mesmo par. É o padrão da amostra: dois pares que se contradizem, cada um repetido em 4 personas. O par contraditório sai da posição das tags na lista, não de escolha nenhuma.
- A DISTRIBUIÇÃO-ALVO não explica isso: ela só existe com porcentagem, e uma LLM seguindo o bloco não alinharia os índices de dois atributos.

Por que a correção trocou quase tudo (hipóteses, em ordem de probabilidade, a conferir no log):

1. `id` do chip diferente da `chave` da LLM (hífen, espaço, rótulo editado na tela). Todos os valores daquele atributo viram "(ausente)".
2. Valor legado partido na vírgula (item 1): a LLM devolve o valor inteiro e ele não casa com as metades.
3. Paráfrase da LLM.

O log diz qual: `"{nome}: comport '{atributo}' (ausente) → ..."` é o caso 1; `"... '{valor da LLM}' → ..."` é 2 ou 3. Mas o log imprime só as 30 primeiras linhas (`:986`, layer `:553`), e 16 × 4 trocas passam disso. O CloudWatch do `aira-persona-orchestration` daquela geração mostra pelo menos o total.

Sobre a ordem pedida no prompt ("comportamentais DEPOIS de renda e investimento"):

- A Fase 2 é **uma chamada só** para o lote inteiro: `_gerar_lote(quantidade)` em `:1111` (layer `:653`), com top-up das faltantes em chamadas separadas (`:1113-1118`).
- O retorno é `json_schema` (sem `strict`: `adapters/llm/litellm_http.py:96-106`; na layer, `_llm_structured` usa o `parse` do SDK, `camada_psicografica.py:365-376`), gerado em geral na ordem do schema. `PersonaIndividualV3` (`schemas_v3.py:442`, layer `gerador_personas.py:90`) é `demografia`, depois `atributos_comportamentais`, depois `narrativa`. A `renda_familiar` (`schemas_v3.py:414`, layer `:61`) já sai antes dos comportamentais de cada persona.
- **Investimento não é campo.** Não existe no schema da Fase 2 nem em lugar nenhum do `src` da API (só uma menção solta em `camada_psicografica.py:2235`). Um "investimentos de R$ 28.000" na ficha é texto dentro da `renda_familiar` (item 11).

## Crítica

1. **A causa apontada está meio certa.** É a correção determinística, sim. Mas não é a cota por atributo: é a troca em massa de valores que a LLM tinha escolhido, com o mesmo índice `i` em todos os atributos. Corrigir só o prompt não muda nada se a correção continuar jogando fora as escolhas da LLM.
2. **"Cota por combinação" é grande demais e não resolve sozinha.** Exige um catálogo de combinações coerentes que não existe. Quem saberia montá-lo é a LLM, que já monta cada persona inteira. O caminho mais curto é deixar a escolha da LLM sobreviver.
3. **Mudança mínima que elimina os pares contraditórios criados pela correção:**
   - casar atributo por `id` **ou** rótulo, com `-`, `_` e espaço tratados como iguais. Isso sozinho deve devolver à LLM a maior parte dos valores;
   - quando trocar de fato, não usar o mesmo `i` em todos os atributos. Preferir o valor que já aparece junto com os outros valores da persona nas personas que a LLM fez certo, e depois espalhar as combinações;
   - resumir no log, por atributo, quantos valores foram trocados, e avisar quando passar de 25%.
4. **Detectar contradição sem LLM só com lista declarada.** Heurística de texto ("todo dia" contra "só quando precisa") é frágil e específica de domínio. Uma lista de pares incompatíveis por `id` de atributo e valor é confiável, mas não tem onde morar hoje: `mapChipsToAtributos` (`map-chips-to-atributos.ts:37-60`) refaz `categorias` só com `id`, `nome` e `tags`, e qualquer campo a mais se perde no caminho do front ao backend. Fica para depois, com contrato novo combinado com o front. Sem a lista, o que dá para fazer sem LLM é não **criar** o par: manter a escolha da LLM e usar a co-ocorrência das personas mantidas como evidência.
5. **Prompt: "depois" já é a ordem.** O que falta é dizer que os comportamentais dependem do perfil e não podem se negar. E a diretriz 1 ("Fidelidade Estatística", `:322`) empurra a LLM para dividir igual mesmo sem porcentagem. Não repetir exemplo literal de par no prompt: o item 3 mostra que a LLM aplica exemplo como regra.
6. **Risco da proposta: "listar os trocados" não basta.** Valor trocado contradiz a `descricao`, os `ganhos` e as `dores` que a LLM escreveu na mesma chamada com o valor original. Cada troca evitada vale mais que uma troca listada.

## Correção

### 1. Casamento tolerante (as duas cópias)

Novo helper em `coerencia_perfil.py` (arquivo idêntico nas duas cópias, comparado por `test_modulo_identico_na_layer`):

```python
def chave_atributo(s: Any) -> str:
    """'Relação com a marca' / 'relacao-com-a-marca' / 'relacao_com_a_marca' → 'relacao_com_a_marca'."""
    return re.sub(r"[\s\-_]+", "_", _norm(s)).strip("_")
```

Índice dos escolhidos pela LLM: por `chave_atributo(a["id"])` e também por `chave_atributo(a["nome"])`. Busca do atributo do grupo: primeiro por `chave_atributo(c["id"])`, depois por `chave_atributo(c["nome"])`. Valor continua casando por `_norm` exato.

### 2. Troca por lote, sem alinhar índices

Nova função em `coerencia_perfil.py`:

```python
def corrigir_comportamentais_do_lote(perfis, comp, relatorio, incompativeis=()) -> None:
```

Pseudocódigo:

```
1. para cada persona: casar cada atributo (passo 1); valor válido fica, com o casing da tag.
2. evidência = contagem de pares (atributo, valor) que aparecem juntos nas personas
   em que a LLM acertou os dois.
3. uso[atributo][valor] = quantas personas já têm o valor (mantidos contam).
   cota_restante = cota da tag (se houver porcentagem) menos o uso.
4. para cada persona, na ordem; para cada atributo a trocar, na ordem:
   candidatos = tags com cota_restante > 0 (com porcentagem) ou todas (sem)
   tirar os que formam par declarado em `incompativeis` com valores já fixos
   escolher o menor por:
     (- evidência com os valores já fixos da persona,
      vezes que a combinação já saiu nesta correção,
      - cota_restante (com porcentagem) ou uso (sem),
      posição da tag)
   gravar, atualizar uso e combinações, registrar no relatório.
5. resumo no relatório: "comport '<nome>': <k> de <n> trocados";
   se k/n > 0,25: "AVISO: conferir id do chip contra a chave da LLM".
```

Com um atributo só, a regra reproduz o comportamento de hoje: sem porcentagem dá `i % len(tags)` quando nenhum valor foi mantido, e com valores mantidos prefere o menos usado; com porcentagem dá a sequência de `_tag_da_vez` (os testes de cota continuam valendo).

Onde chamar:

- API, `gerador_personas.py`: tirar a chamada de `:944-945` de dentro de `_corrigir_perfil` e chamar uma vez, depois do laço de `:981-982`: `coerencia_perfil.corrigir_comportamentais_do_lote(perfis, comp, relatorio)`. `_corrigir_comportamentais` (`:861-890`) sai. Atualizar o comentário de `:776-781`, que diz "a escolha é SEMPRE `_tag_da_vez`".
- Layer, `gerador_personas.py`: tirar o bloco `:526-549` do laço e chamar a mesma função depois dele.
- Log, nas duas: trocar `relatorio[:30]` (`:986`, layer `:553`) por resumo por regra mais as 30 primeiras linhas.

O parâmetro `incompativeis` nasce vazio. Ele existe para quando houver lista declarada (ver Crítica, ponto 4).

### 3. Prompt da Fase 2 (as duas cópias, mesmo texto)

`gerador_personas.py:324` (layer `:352`), acrescentar ao fim da diretriz 3:

> Escolha os valores comportamentais a partir da profissão, da renda, da história de cada persona e do que o briefing diz do produto ou da categoria. Os valores de uma mesma persona precisam ser compatíveis entre si: nenhum pode negar outro. Sem porcentagem no JSON, a distribuição dos comportamentais segue o perfil de cada persona, não uma divisão igual entre os valores.

`:322` (layer equivalente), diretriz 1: trocar "Se o JSON indica 80%..." por uma frase que limite a fidelidade aos atributos **com** porcentagem.

### 4. Dado de patrimônio: só pelo item 11

Este item não cria campo de patrimônio. O `investimentos` opcional do item 11 (`11-renda-investimento-numerico.md`) já entra na `demografia` só quando o briefing falar de investimento, e `_perfil_v3_para_flat` (`:996-1012`; na layer, inline em `_gerar_lote`, `:628-647`) já o copia. Quem precisar cruzar comportamentais com patrimônio usa esse campo, quando houver.

## Testes

Em `apps/api-personas-sinteticas-quali/tests/unit/test_briefing_na_geracao.py`, no padrão de `test_valor_comportamental_com_porcentagem_da_llm_e_recopiado_limpo` (`GeradorPersonas(camada=SimpleNamespace(model="dummy"))` e `_validar_e_corrigir_perfis`):

- `test_comportamental_com_id_em_hifen_casa_com_a_chave_da_llm`: atributo do grupo `{"id": "relacao-com-a-marca", "tags": ["Fiel", "Compara antes de comprar"]}`; persona com `{"id": "relacao_com_a_marca", "valor": "Compara antes de comprar"}`. Valor fica; relatório vazio.
- `test_comportamental_casa_pelo_rotulo_quando_a_chave_difere`: `chave` `relacao_marca`, `nome` "Relação com a Marca", atributo do grupo `id` `relacao_com_a_marca` com o mesmo `nome`. Valor fica.
- `test_troca_sem_evidencia_espalha_as_combinacoes`: 16 personas sem comportamentais, dois atributos de 4 valores sem porcentagem. Cada valor sai 4 vezes e as 16 combinações (A, B) são distintas.
- `test_troca_prefere_o_par_que_a_llm_usou`: 3 personas válidas com A="Compara antes de comprar" e B="Usa só quando precisa"; a quarta tem A="Compara antes de comprar" e B ausente. B da quarta sai "Usa só quando precisa".
- `test_troca_respeita_a_cota_com_porcentagem`: os asserts de `test_correcao_aplica_a_cota_e_nunca_grava_a_porcentagem` continuam passando sem mudança.
- `test_relatorio_resume_trocas_por_atributo`: 16 personas com `id` que não casa. O relatório tem "16 de 16 trocados" e o aviso de 25%.
- `test_incompativeis_declarados_nunca_saem_juntos`: `incompativeis=[(("a", "X"), ("b", "Y"))]`, persona com a="X" e b ausente. b nunca é "Y".

Paridade e caracterização:

- `tests/unit/test_coerencia_local_ocupacao.py`: novo `test_layer_corrige_comportamentais_igual_a_api`, no molde de `test_layer_corrige_igual_a_api` (`:295`), com atributos comportamentais e personas meio válidas.
- `test_paridade_do_prompt_da_fase2_com_a_layer` precisa continuar verde depois da mudança do prompt nas duas cópias.
- `tests/unit/test_gerador_personas_caracterizacao.py`: os goldens `valida_b2c`, `valida_b2b` e `valida_comport_casing` (`tests/unit/goldens/`) podem mudar onde houve troca. Regerar com o diff revisado: só a escolha do valor trocado pode mudar, nunca um valor que a LLM acertou.
- Layer, `tests/test_gerador_personas.py`: `test_validar_e_corrigir_aplica_a_cota_sem_a_porcentagem` continua igual.

## Aceite

- No log de aderência das próximas gerações, de qualquer grupo, a fração de comportamentais trocados por atributo fica abaixo de 25%. Se não ficar, o aviso aponta qual atributo, e a causa é o `id` do chip.
- As combinações criadas pela correção não se repetem por posição: nenhum par de valores trocados aparece igual em 4 personas, como hoje.
- Sem par contraditório nas fichas de um grupo de 16, conferido pela leitura do critério de coerência.
