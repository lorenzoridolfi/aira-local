# Voz: lista fixa por faixa, gênero e escolaridade (item 4)

Base: mac-origin/develop fac80615f

Caminhos abreviados:
- API: `apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/`
- Layer: `apps/microservices/layers/aira-persona-domain-layer/python/`
- Lambda de orquestração: `apps/microservices/persona/aira-persona-orchestration/src/handler.py`
- Testes da API: `apps/api-personas-sinteticas-quali/tests/unit/`
- Testes da layer: `apps/microservices/layers/aira-persona-domain-layer/tests/`

## Sintoma

Duas amostras de 16 personas da faixa sênior, geradas em hml em 12/11:
- "acho que / pelo que sei / se não me engano" em 14 a 16 de 16 em cada amostra.
- Interjeições iguais por gênero. "cara, tá, pô, entendeu" nos dois homens de ensino médio.
- "Fala por exemplo concreto e só depois generaliza" em 14/16 numa amostra e 8/16 na outra.
- Causa provável: listas `senior_*` de `corpus_fala.py:45-48` e `:58`; a busca de ressalvas em `camada_psicografica.py:~1021` cai em `senior_qualquer`; `_ESTILOS_ABSTRACAO` (`:67-93`) não tem `senior_F_*`, e toda mulher da faixa sênior cai em `episodico` (`:1033`).
- Proposta: sortear 1 ou 2 itens por persona sem repetir a combinação no grupo; ressalva só com Neuroticismo alto ou Abertura baixa; estilo de abstração pelo OCEAN e pela narrativa; incluir `senior_F_*`.

## O que o código mostra

**Corpus.**
- `geracao/corpus_fala.py:45-48`: `senior_M_superior`, `senior_F_superior`, `senior_M_medio`, `senior_F_medio`. Confere.
- `geracao/corpus_fala.py:58`: `senior_qualquer = ["na minha época", "pelo que sei", "acho que", "se não me engano"]`. Confere.
- A layer tem os mesmos dicionários dentro de `camada_psicografica.py:62-119` (fillers `:77-80`, `senior_qualquer` `:90`, `_ESTILOS_ABSTRACAO` `:93-119`). Comparei: conteúdo idêntico ao da API. A layer não tem `corpus_fala.py`.

**Seleção (`perfil_voz`).** API `geracao/camada_psicografica.py:1009-1044`; layer `camada_psicografica.py:449-487`.
- Ressalvas, API `:1021-1025` (layer `:464-468`): monta `senior_superior` ou `senior_medio`, não acha, cai no primeiro com prefixo `senior`, que é `senior_qualquer`. Confere.
- `_ESTILOS_ABSTRACAO`: API `:67-93`.
- Fallback `episodico` em API `:1033` (layer `:476`). Confere, mas a causa é maior. A segunda busca (`:1030-1032`) pega o primeiro estilo com perfil que começa por `faixa_gen`. Para `senior_M`, o primeiro na ordem do dicionário é `episodico` (que tem `senior_M_medio`, `:74`). Resultado:
  - toda mulher da faixa sênior → `episodico` (pelo default);
  - homem da faixa sênior de médio → `episodico` (casamento exato, `senior_M_medio` está na lista em `:74`); de pós ou fundamental → `episodico` (pelo prefixo);
  - só `senior_M_superior` escapa, para `pragmatico` (`:84`).
  Isso fecha os 14/16 se a amostra tinha 2 homens de superior.

**Não há sorteio nenhum.** `perfil_voz` devolve as listas inteiras.
- O docstring de `corpus_fala.py:18` diz que "as listas são amostradas por random.choice". Não é verdade no código atual.
- Prompt de simulação: os 5 primeiros fillers e as 3 primeiras ressalvas, na ordem do corpus (API `:1235-1236`; layer `:1112-1113`). Toda persona da faixa sênior recebe "na minha época, pelo que sei, acho que".
- Resumo: recebe o `perfil_voz` inteiro em `calibracao` (API `:1444-1449`) e a ordem "Use o bloco perfil_voz (fillers, hedgers, estilo de abstração) como insumo direto para o campo expressao_comunicacao" (API `:1471`; layer `:1005`). É daí que "Expressão e Comunicação" copia a lista toda, com "se não me engano". Confere.
- O `perfil_voz` também vai inteiro no JSON de todas as etapas, porque entra no `perfil_acc` (API `persona_generation.py:195`; layer `persona_worker.py:112`). Narrativa e âncoras mandam usar `perfil_voz.abstracao` (API `:1836`, `:2347`; layer `:541`, `:898`).
- Cada estilo tem uma frase de exemplo fixa ("Lembro que uma vez...", `:76`), que vai igual para todos do estilo como "Exemplo de como você soa" (`_bloco_fala`, `:752-764`).

**Ordem das etapas.** API `persona_generation.py:182-224`; layer `persona_worker.py:97-131`.
- Etapa 0: voz. Etapa 2: narrativa (já usa `abstracao`). Etapa 3: OCEAN, atribuído a partir da narrativa.
- Quando a voz é escolhida, o OCEAN não existe.

**As personas são geradas isoladas.**
- API: um `_worker_persona` por persona (`persona_generation.py:142`), em tarefas paralelas (`:484`).
- Lambda: uma persona por invocação (`persona_worker.py:9-13`); o fan-out está no handler de orquestração (`:134-150`).
- O único objeto de grupo é a lista `perfis`, logo depois da Fase 2 e antes do fan-out:
  - API `persona_generation.py:415-423` (`gerar_personas_sse`) e `:459-468` (`gerar_direto_sse`);
  - API `preview_service.py:33-35` (o preview grava o `perfil` inteiro; o confirmar relê em `persona_generation.py:531-536`);
  - Lambda de orquestração `handler.py:117-125`, com a `camada` criada em `:114`.

**Aleatoriedade.** `RandomizationUtil.ensure_random_seed` (API `camada_psicografica.py:124-132`; layer `:155-163`) re-semeia o `random` global com relógio e pid. Roda a cada `randomize_list_field`, que cada worker chama para o JTBD (`persona_generation.py:198`). Qualquer sorteio no `random` global é imprevisível e apaga a semente de teste. O golden `test_prompt_simulacao_caracterizacao.py:207` semeia o global; o `sonar-project.properties` (perto da linha 105) explica por que o `random` não virou `SystemRandom`.

**Testes que tocam a voz.**
- Layer `test_camada_psicografica_etapas.py:167-190`: pede listas não vazias.
- API goldens `goldens/enriq_*.txt` via `test_prompt_simulacao_caracterizacao.py:191-209`. Perfis de 34 anos e vazio; nenhum da faixa sênior.
- Goldens `goldens/sim_*.txt`: usam um `perfil_voz` fixo do próprio teste (`:85`). Não mudam.
- Stubs `perfil_voz(self, **kw)` em `test_persona_generation.py:169`, `test_publica_mudanca_grupos.py:65`, `test_tenant_na_escrita.py:357`; e na layer `test_persona_worker.py:76` e `:174` (MagicMock com `return_value` / `side_effect`, no teste de `:172`). Todos aceitam argumento novo por nome.

**Paridade.** Nenhum teste compara `perfil_voz`, o corpus ou o prompt do resumo entre API e layer. Os que existem cobrem a Fase 2 (`test_briefing_na_geracao.py:548`, `:554`, `:561`, `:606`) e `coerencia_perfil.py` (`test_coerencia_local_ocupacao.py:279` `test_modulo_identico_na_layer`, `:295`).

## Crítica

1. **Onde guardar o estado do grupo.** Não há objeto de grupo durante a geração das personas. Há a lista `perfis` antes do fan-out. O sorteio entra ali e grava o resultado em cada perfil (`perfil["voz_do_grupo"]`). O perfil viaja inteiro no payload da Lambda (`handler.py:135-144`) e no preview, então a escolha chega ao worker sem estado compartilhado.
2. **"Sem repetir a combinação" não fecha a conta.** `senior_qualquer` tem 4 itens: há 10 combinações de 1 ou 2 itens para 16 personas. A regra possível é "repetir o mínimo, nenhum item em mais da metade". Para fillers, com 5 ou 6 itens por gênero, há 15 a 21 combinações para 8 personas: aí dá para não repetir.
3. **Ressalva pelo OCEAN não dá na etapa 0.** Exige ajuste depois da etapa 3. E recria o defeito do item 3: "se não me engano" se e só se Neuroticismo ≥ 7 é uma regra de corte que o `corte_unico` do item 3 pega. Recomendo a primeira versão sem OCEAN: uma cota no grupo, cerca de um terço sem ressalva. Se quiserem o OCEAN depois, só nos extremos (Neuroticismo ≤ 3 tira a ressalva), e nunca como regra única.
4. **Abstração pelo OCEAN e pela narrativa é circular.** A narrativa usa a abstração, e o OCEAN sai da narrativa. A abstração tem de ser escolhida antes: sorteio no grupo entre os estilos compatíveis com a chave, com teto por estilo.
5. **O resumo reinventa a voz.** Mesmo com 1 ou 2 itens, a ordem da `:1471` ("insumo direto") e o tom de "terceira pessoa com a voz da persona" deixam o modelo acrescentar "né" e "acho que" por conta própria. A instrução precisa limitar.
6. **Ampliar o corpus é decisão de dado.** O corpus diz ser de transcrições reais (Curitiba, 2024). Criar `senior_superior` e `senior_medio` com itens novos é inventar dado. Se for feito, com fonte e decisão de produto. A correção abaixo não depende disso.
7. **Semente.** Usar `random.Random(semente)` local, nunca o global. Para reproduzir um grupo, derivar a semente do `grupo_id` ou `job_id` com `hashlib`; o `hash()` de string muda a cada processo.
8. **Preview antigo.** Preview gravado antes do deploy não tem `voz_do_grupo`. O worker cai no comportamento de hoje (lista inteira). Aceitável, ou cortar para 2 dentro de `perfil_voz` com um `Random` local.
9. **Medir o aceite por item normalizado.** "né" está nas quatro listas `senior_*`, como "né" e "né?". Contar sem pontuação.

## Correção

### 1. Módulo novo, idêntico nos dois lugares

`geracao/voz_do_grupo.py` (API) e `voz_do_grupo.py` (layer), byte a byte iguais, como `coerencia_perfil.py`. Sem import do projeto, para não divergir entre `personas_sinteticas_quali.application.geracao.x` e `x`. Recebe os pacotes que `perfil_voz` já monta.

```python
"""Escolha da voz no nível do grupo. Mesmo arquivo na API e na layer."""
from __future__ import annotations

import itertools
import itertools
import math
import random
from collections import Counter
from typing import Any, Callable, Dict, List


def _menos_usada(opcoes, uso_combo, uso_item, rng):
    rng.shuffle(opcoes)
    return min(opcoes, key=lambda c: (uso_combo[c], sum(uso_item[i.rstrip("?")] for i in c)))


def sortear_vozes(pacotes: List[Dict[str, Any]], rng: random.Random) -> List[Dict[str, Any]]:
    n = len(pacotes)
    sem_ressalva = set(rng.sample(range(n), k=round(n / 3))) if n >= 3 else set()
    teto_estilo = math.ceil(n / 2)
    uso_combo, uso_item, uso_estilo = Counter(), Counter(), Counter()
    escolhas = []
    for i, p in enumerate(pacotes):
        fill = _menos_usada(
            [c for k in (1, 2) for c in itertools.combinations(p["fillers"], k)],
            uso_combo, uso_item, rng,
        )
        hedg = () if i in sem_ressalva else _menos_usada(
            [c for k in (1, 2) for c in itertools.combinations(p["hedgers"], k)],
            uso_combo, uso_item, rng,
        )
        livres = [e for e in p["abstracoes_compativeis"] if uso_estilo[e] < teto_estilo]
        estilo = min(livres or p["abstracoes_compativeis"],
                     key=lambda e: (uso_estilo[e], rng.random()))
        for c in (fill, hedg):
            uso_combo[c] += 1
            uso_item.update(x.rstrip("?") for x in c)  # "né" e "né?" são o mesmo marcador
        uso_estilo[estilo] += 1
        escolhas.append({"fillers": list(fill), "hedgers": list(hedg), "estilo": estilo})
    return escolhas


def carimbar_vozes(perfis: List[Dict[str, Any]], perfil_voz: Callable[..., Dict[str, Any]],
                   rng: random.Random) -> None:
    pacotes = [
        perfil_voz(idade=p.get("idade", 30), genero=p.get("genero", ""),
                   escolaridade=p.get("escolaridade", ""), classe_social=p.get("classe_social", ""))
        for p in perfis
    ]
    for p, escolha in zip(perfis, sortear_vozes(pacotes, rng)):
        p["voz_do_grupo"] = escolha
```

O código acima é um esboço. O dev pode trocar a heurística, desde que os testes abaixo passem.

### 2. `perfil_voz` aceita a escolha e expõe os estilos compatíveis

API `geracao/camada_psicografica.py:1009-1044`; layer `camada_psicografica.py:449-487`.

```python
def perfil_voz(self, idade, genero, escolaridade, classe_social="", escolha=None):
    ...  # cálculo atual de fillers, hedgers e abstracao, sem mudança
    compativeis = [e for e, d in _ESTILOS_ABSTRACAO.items() if chave in d["perfis"]] \
        or [e for e, d in _ESTILOS_ABSTRACAO.items()
            if any(x.startswith(f"{faixa}_{gen}") for x in d["perfis"])] \
        or list(_ESTILOS_ABSTRACAO)
    if escolha:
        fillers = list(escolha.get("fillers") or fillers[:2])
        hedgers = list(escolha.get("hedgers") or [])
        estilo = escolha.get("estilo")
        if estilo in _ESTILOS_ABSTRACAO:
            abstracao = {"estilo": estilo, **_ESTILOS_ABSTRACAO[estilo]}
    return {..., "fillers": fillers, "hedgers": hedgers, "abstracao": abstracao,
            "abstracoes_compativeis": compativeis}
```

Sem `escolha`, o retorno de hoje fica igual para as chaves que já existem, e os goldens `enriq_*` só ganham a chave `abstracoes_compativeis`. Regravar esses cinco goldens é esperado. Diga isso no commit, porque o teste avisa contra regravar sem motivo. Com o passo 3, o estilo padrão (sem `escolha`) muda para algumas chaves `senior_*` (por exemplo, `senior_F_superior` passa de `episodico` para `relacional`, o primeiro compatível na ordem do dicionário). Só afeta preview antigo.

### 3. Estilos para a faixa sênior (proposta, a validar)

API `camada_psicografica.py:67-93`; layer `:93-119`. Acrescentar às listas `perfis`:
- `episodico`: `senior_F_medio`, `senior_F_fundamental`, `senior_M_fundamental`
- `relacional`: `senior_F_superior`, `senior_F_medio`, `senior_M_medio`, `senior_F_fundamental`
- `pragmatico`: `senior_F_superior`, `senior_M_medio`, `senior_M_pos`, `senior_M_fundamental`
- `reflexivo`: `senior_F_pos`, `senior_M_superior`
- `analitico`: `senior_M_pos`, `senior_F_pos`

Cada chave `senior_*` fica com 2 ou 3 estilos compatíveis (a fundamental ganha um segundo estilo além do `episodico`). Nenhum golden tem persona da faixa sênior.

A regra vale para toda chave de faixa × gênero × escolaridade, não só para a sênior: nenhuma pode ter um estilo só, porque aí o sorteio não tem o que sortear. O teste `test_toda_chave_tem_pelo_menos_dois_estilos` percorre todas as chaves do corpus, de qualquer idade, e hoje, mesmo com as linhas acima, 14 chaves fora da faixa sênior ficam com um estilo só (conferido rodando o `compativeis` proposto nas 32 combinações do teste):

- `analitico` sozinho: `jovem_F_fundamental`, `jovem_F_medio`, `jovem_F_superior`, `jovem_F_pos`, `jovem_M_superior`, `meia_idade_M_pos`
- `relacional` sozinho: `adulto_F_medio`, `meia_idade_F_fundamental`, `meia_idade_F_medio`, `meia_idade_F_superior`, `meia_idade_F_pos`
- `episodico` sozinho: `adulto_M_medio`, `meia_idade_M_medio`
- `pragmatico` sozinho: `meia_idade_M_superior`

O passo 3 precisa dar um segundo estilo a cada uma delas (a escolha do estilo é de quem valida o corpus, como as linhas `senior_*`). Sem isso, o teste fica vermelho na entrega.

### 4. Chamar o sorteio onde a lista do grupo existe

Logo depois de cada `_gerar_perfis_basicos` / `gerar_perfis_basicos`:
- API `persona_generation.py`, depois de `:423` e de `:468`;
- API `preview_service.py`, depois de `:35`, antes de salvar o preview;
- Lambda `handler.py`, depois de `:125`, antes do fan-out de `:134`.

```python
carimbar_vozes(perfis, camada.perfil_voz, random.Random(semente_do_grupo))
```
Em `persona_generation.py`, a camada é `gerador.camada`. Sem `semente_do_grupo`, usar `random.Random()`. Não carimbar dentro de `_gerar_perfis_basicos`: os testes da Fase 2 passam uma `camada` falsa sem `perfil_voz` (`test_briefing_na_geracao.py:566`, `:579`).

### 5. O worker passa a escolha

API `persona_generation.py:187-192`; layer `persona_worker.py:100-105`:
```python
perfil_voz = camada.perfil_voz(
    idade=..., genero=..., escolaridade=..., classe_social=...,
    escolha=perfil.get("voz_do_grupo"),
)
```

### 6. Resumo não copia nem acrescenta marcadores

API `camada_psicografica.py:1471`; layer `camada_psicografica.py:1005`.

Antes:
```
Revisão de Consistência: Garanta que a tensão central justifique o perfil psicológico e que o estilo de comunicação seja coerente com a identidade. Use o bloco "perfil_voz" (fillers, hedgers, estilo de abstração) como insumo direto para o campo expressao_comunicacao.
```

Depois:
```
Revisão de Consistência: Garanta que a tensão central justifique o perfil psicológico e que o estilo de comunicação seja coerente com a identidade. No campo expressao_comunicacao, descreva como esta persona fala a partir da narrativa e da personalidade. Dos marcadores de fala, cite no máximo os que estão em perfil_voz (fillers e hedgers), sem acrescentar outros. Se perfil_voz.hedgers estiver vazio, a persona fala sem ressalvas: não invente "acho que" ou "se não me engano". Não copie a descrição nem o exemplo de perfil_voz.abstracao; diga com as suas palavras como ela organiza a fala.
```

### 7. Docstring

`corpus_fala.py:18-19`: trocar "as listas são amostradas por random.choice" por "as listas são a fonte do sorteio feito no grupo (voz_do_grupo.py)". O aviso sobre repetição como peso deixa de valer, porque `itertools.combinations` trata repetição como item igual. Dizer isso no docstring ou tirar as duplicatas (hoje não há duplicata nas listas `senior_*`).

## Testes

Sem LLM. Arquivo novo na API (`test_voz_do_grupo.py`) e espelho na layer.

```python
SENIOR = [
    dict(idade=66 + i, genero="Feminino" if i % 2 else "Masculino",
         escolaridade="Superior completo" if i % 3 else "Ensino médio")
    for i in range(16)
]

def _pacotes():
    cam = CamadaPsicografica(llm_falso)
    return [cam.perfil_voz(**p) for p in SENIOR]


def test_cada_persona_recebe_um_ou_dois_marcadores():
    for e in sortear_vozes(_pacotes(), random.Random(1)):
        assert 1 <= len(e["fillers"]) <= 2
        assert 0 <= len(e["hedgers"]) <= 2


def test_nenhum_marcador_em_mais_da_metade():
    escolhas = sortear_vozes(_pacotes(), random.Random(1))
    uso = Counter(x.rstrip("?") for e in escolhas for x in e["fillers"] + e["hedgers"])
    assert max(uso.values()) <= 8


def test_um_terco_sem_ressalva():
    escolhas = sortear_vozes(_pacotes(), random.Random(1))
    assert sum(1 for e in escolhas if not e["hedgers"]) == round(16 / 3)


def test_nenhum_estilo_em_mais_da_metade_e_mulher_nao_e_so_episodica():
    escolhas = sortear_vozes(_pacotes(), random.Random(1))
    assert max(Counter(e["estilo"] for e in escolhas).values()) <= 8
    mulheres = [e for p, e in zip(SENIOR, escolhas) if p["genero"] == "Feminino"]
    assert {e["estilo"] for e in mulheres} != {"episodico"}


@pytest.mark.parametrize("idade", [22, 35, 48, 66])
@pytest.mark.parametrize("genero", ["Feminino", "Masculino"])
@pytest.mark.parametrize("escolaridade", ["Ensino fundamental", "Ensino médio", "Superior completo", "Pós-graduação"])
def test_toda_chave_tem_pelo_menos_dois_estilos(idade, genero, escolaridade):
    # A regra vale para qualquer faixa, não só a sênior: com um estilo só, o sorteio não tem o que sortear.
    pacote = CamadaPsicografica(llm_falso).perfil_voz(idade=idade, genero=genero, escolaridade=escolaridade)
    assert len(pacote["abstracoes_compativeis"]) >= 2


def test_mesma_semente_mesma_escolha_e_global_intocado():
    estado = random.getstate()
    a = sortear_vozes(_pacotes(), random.Random(7))
    b = sortear_vozes(_pacotes(), random.Random(7))
    assert a == b
    assert random.getstate() == estado


def test_perfil_voz_com_escolha_corta_as_listas():
    escolha = {"fillers": ["olha"], "hedgers": [], "estilo": "relacional"}
    voz = CamadaPsicografica(llm_falso).perfil_voz(70, "Feminino", "Superior", escolha=escolha)
    assert voz["fillers"] == ["olha"] and voz["hedgers"] == []
    assert voz["abstracao"]["estilo"] == "relacional"


def test_prompt_de_simulacao_leva_so_o_sorteado():
    voz = CamadaPsicografica(llm_falso).perfil_voz(
        70, "Feminino", "Superior", escolha={"fillers": ["olha"], "hedgers": [], "estilo": "relacional"})
    prompt = CamadaPsicografica(llm_falso).gerar_prompt_simulacao(
        {"nome_completo": "X"}, {"perfil_voz": voz})
    assert "Use naturalmente estes fillers: olha\n" in prompt
    assert "se não me engano" not in prompt


def test_resumo_nao_manda_copiar_o_perfil_voz():
    # LLM falso que guarda as mensagens, como em test_ocean_escala_e_atribuicao.py:33
    ...
    assert "como insumo direto para o campo expressao_comunicacao" not in prompt
    assert "sem acrescentar outros" in prompt


def test_worker_passa_a_escolha_do_perfil():
    # stub de camada que registra os kwargs de perfil_voz (test_persona_generation.py:169)
    ...
    assert kwargs["escolha"] == perfil["voz_do_grupo"]
```

Paridade:
- `test_voz_do_grupo_identico_na_layer`: `(layer / "voz_do_grupo.py").read_text() == api.read_text()`, como `test_coerencia_local_ocupacao.py:279-280`.
- `test_corpus_igual_na_layer`: `_FILLERS`, `_HEDGERS` e `_ESTILOS_ABSTRACAO` da API iguais aos da layer carregada por caminho.
- `test_perfil_voz_igual_na_layer`: para as 16 combinações de `SENIOR`, com e sem `escolha`, o retorno é igual.
- `test_prompt_do_resumo_igual_na_layer`: mensagens capturadas iguais nas duas cópias.

Orquestração: `aira-persona-orchestration/tests/test_handler.py` já faz mock de `gerar_perfis_basicos` (`:66`). Acrescentar um caso que confere `voz_do_grupo` em cada `Payload` enviado ao `lambda_client.invoke`.

## Aceite

Unitário (bloqueia o merge):
- Testes acima verdes na API e na layer.
- Paridade verde.
- Goldens `enriq_*` regravados só pela chave `abstracoes_compativeis`. Diff conferido no MR.

Na regeneração de um grupo de 16:
- Nenhum marcador (normalizado, sem "?") em mais de 8 personas, contado em "Expressão e Comunicação" e no prompt de simulação gravado.
- Cerca de um terço do grupo sem ressalva.
- Nenhum estilo de abstração em mais de 8 personas. "Generaliza no final" em no máximo metade do grupo.
- Cada combinação de faixa e gênero com 4 ou mais personas no grupo usa pelo menos 2 estilos de abstração.
