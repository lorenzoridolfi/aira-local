"""A rubrica do gate era o último arquivo que entregava o próprio frontmatter.

Os 44 cards de método já saem sem ele desde que `engine.methods._read` existe, e a
docstring de lá NOMEIA a lacuna: "a rubrica NÃO passa por aqui — `runner._load_rubric`
abre o arquivo direto". Fechá-la é consistência com o que já roda, não aposta nova:
`name`, `type`, `kind`, `sources` são metadado do loader e não mudam comportamento de
modelo nenhum.

O que importa provar aqui não é o corte — é a INÉRCIA dele. A rubrica tem dois
consumidores de código, e os dois decidem coisas que se veem no selo:

  · `_dimensoes_da_rubrica` monta o `enum` do `response_format` com `strict: true`. Uma
    dimensão a menos aqui é o defeito de o gate encolher para as canônicas;
  · `_severidade_das_dimensoes` monta o mapa que decide **o que reprova**.

Os dois só olham linhas que casam `| nome | … | alta|média|baixa |`, e nenhuma linha de
frontmatter casa. Isto está escrito em vários comentários; estes testes EXECUTAM as duas
funções nos dois arquivos, com e sem frontmatter, e comparam.

⚠️ A docstring de `runner._load_rubric` já citava este arquivo ("travado em
`tests/test_gate_rubrica_frontmatter.py`") antes de ele existir aqui — afirmação herdada
do repositório de origem no porte. Este arquivo torna a citação verdadeira.
"""

import os

import pytest

from v2 import config
from v2.engine.methods import _FRONTMATTER
from v2.engine.runner import CrewRunner
from v2.engine.verification import (
    _dimensoes_da_rubrica,
    _severidade_das_dimensoes,
    norm_dimensao,
)

RUBRICAS = ("readout-workshop", "readout-crisis")


def _caminho(slug: str) -> str:
    """Mesmo path que `runner._load_rubric` monta — e do MESMO `config`.

    ⚠️ `v2.config` e o `config` de topo têm ambos um `CREW_SKILL_DIR`, calculados com
    âncoras diferentes (`_script_dir` contra `_app_root`) e fallbacks diferentes. O
    `_load_rubric` usa o da v2; usar o outro aqui faria os testes abaixo caírem no
    `skip` — verdes, silenciosos e provando nada.
    """
    return os.path.join(
        config.CREW_SKILL_DIR, "library", "knowledge", "methods", f"{slug}.md"
    )


def test_as_rubricas_estao_onde_o_runner_procura():
    """Guarda contra o modo de falha dos testes abaixo: `skip` não é verde.

    Os três testes seguintes pulam quando a rubrica não está no skill — legítimo, porque
    um skill pode não trazer as duas. Mas se o PATH estiver errado todos pulam de uma
    vez, a suíte fica verde e a cobertura é zero. Esta asserção falha alto nesse caso.
    """
    ausentes = [slug for slug in RUBRICAS if not os.path.exists(_caminho(slug))]
    assert not ausentes, (
        f"rubricas não encontradas em {config.CREW_SKILL_DIR}: {ausentes} — "
        f"se o corpus mudou de lugar, os testes abaixo estão pulando sem avisar"
    )


@pytest.mark.parametrize("slug", RUBRICAS)
def test_o_corte_e_inerte_para_os_dois_consumidores(slug):
    """A prova, executada — não deduzida do formato da regex."""
    caminho = _caminho(slug)
    if not os.path.exists(caminho):
        pytest.skip(f"rubrica {slug} não está neste skill")
    with open(caminho, encoding="utf-8") as f:
        inteiro = f.read()
    cortado = _FRONTMATTER.sub("", inteiro).strip()

    assert _dimensoes_da_rubrica(inteiro) == _dimensoes_da_rubrica(cortado)
    assert _severidade_das_dimensoes(inteiro) == _severidade_das_dimensoes(cortado)
    # E não é vácuo: a rubrica TEM dimensões, senão os dois lados seriam `[]` e a
    # igualdade não provaria nada.
    assert len(_dimensoes_da_rubrica(cortado)) >= 6


@pytest.mark.parametrize("slug", RUBRICAS)
def test_o_frontmatter_realmente_sai(slug):
    caminho = _caminho(slug)
    if not os.path.exists(caminho):
        pytest.skip(f"rubrica {slug} não está neste skill")
    carregada = CrewRunner._load_rubric(slug)
    assert carregada, "a rubrica tem de continuar carregando"
    assert not carregada.startswith("---"), "o frontmatter tem de ter saído"
    with open(caminho, encoding="utf-8") as f:
        inteiro = f.read()
    # O disco fica intacto: o índice do acervo e a autoria leem o frontmatter e não
    # podem perdê-lo.
    assert inteiro.startswith("---"), "o corte é na LEITURA, nunca no arquivo"
    assert len(carregada) < len(inteiro)


@pytest.mark.parametrize("slug", RUBRICAS)
def test_duas_linhas_nao_podem_normalizar_no_mesmo_nome(slug):
    """Nome de dimensão é chave, e `_severidade_das_dimensoes` é um dict.

    Duas linhas da tabela que normalizem igual — por acento, por espaço duplo, por rabo
    depois de `:` — não dão erro: a segunda SOBRESCREVE a primeira e uma severidade
    declarada some sem log. Ao mesmo tempo `_dimensoes_da_rubrica` devolve as duas
    grafias para o `enum`, então o juiz pode emitir a que perdeu e a busca de severidade
    cai na que ficou.

    O gatilho foi medir o banco na origem: 18 sessões de crise com 26 grafias de dimensão
    que colapsam em 17 — 9 pares só de acento. Aquilo é fóssil (`norm_dimensao` já
    normaliza e o `enum` fechado impede grafia nova), mas descreve exatamente o que uma
    linha nova mal escrita reintroduziria, e do lado da rubrica ninguém olhava.
    """
    caminho = _caminho(slug)
    if not os.path.exists(caminho):
        pytest.skip(f"rubrica {slug} não está neste skill")
    with open(caminho, encoding="utf-8") as f:
        texto = f.read()
    nomes = _dimensoes_da_rubrica(texto)
    assert len(nomes) >= 6, "sem dimensões o teste não prova nada"

    vistos: dict[str, str] = {}
    for nome in nomes:
        chave = norm_dimensao(nome)
        anterior = vistos.get(chave)
        assert anterior is None, (
            f"{slug}: '{nome}' e '{anterior}' normalizam ambos para '{chave}' — "
            f"a severidade de um dos dois seria perdida em _severidade_das_dimensoes"
        )
        vistos[chave] = nome
