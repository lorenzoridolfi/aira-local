"""Caracterização das duas regex de seção do runner da v2.

⚠️ POR QUE ESTE ARQUIVO EXISTE, e por que ele NÃO conserta nada: o Sonar aponta
`python:S6019` em `_RESUMO_RE` e `_DECLARACOES_RE` — "quantificador reluctant que só casará
0 repetições". **Medido: é falso positivo.** As duas capturam o que o autor quis, e estes
testes são a prova disso, executável.

A hipótese para o alarme é o *lookahead* `(?=(?:^##+\\s)|\\Z)`: um lookahead é de largura
zero, e o analisador parece ler "casa vazio" como "casa sempre" — o que faria o `.*?` parar
na primeira posição. Não é o que acontece.

O que **é** legítimo no apontamento é o `python:S6395`: o grupo `(?:…)` em volta de uma
única alternativa é mesmo desnecessário. Estes testes existem para provar que removê-lo não
muda uma vírgula do que as duas regex capturam.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

from v2.engine.runner import _DECLARACOES_RE, _RESUMO_RE, _resumo, _strip_declarations


# ── _RESUMO_RE: o bloco '## Resumo' até a próxima seção ──────────────────────


def test_resumo_para_na_proxima_secao():
    texto = "## Resumo\nlinha um\nlinha dois\n\n## Outra seção\nnão é resumo\n"
    m = _RESUMO_RE.search(texto)
    assert m is not None
    assert m.group(1) == "linha um\nlinha dois\n\n"


def test_resumo_sem_proxima_secao_vai_ate_o_fim():
    """O caso que o `\\Z` do lookahead cobre — e que o S6019 diria ser impossível."""
    m = _RESUMO_RE.search("## Resumo\nsó isso\n")
    assert m is not None
    assert m.group(1) == "só isso\n"


def test_resumo_aceita_heading_de_qualquer_nivel_e_ignora_caixa():
    """`##+` e as flags `i`/`m` — o modelo não é confiável quanto a nível nem a caixa."""
    m = _RESUMO_RE.search("### RESUMO\ncorpo\n#### Depois\nx\n")
    assert m is not None
    assert m.group(1) == "corpo\n"


def test_resumo_ausente_nao_casa():
    assert _RESUMO_RE.search("## Contexto\nnada de resumo aqui\n") is None


def test_resumo_atravessa_linha_em_branco_sem_parar():
    """`(?s)` é o que impede o `.*?` de parar no primeiro `\\n` — o coração do S6019."""
    m = _RESUMO_RE.search("## Resumo\na\n\n\nb\n## Fim\n")
    assert m is not None
    assert m.group(1) == "a\n\n\nb\n"


def test_resumo_pela_funcao_que_o_usa():
    """`_resumo()` é o call site real: extrai o bloco e aplica o cap."""
    artefato = "## Contexto\nirrelevante\n\n## Resumo\nA conclusão.\n\n## Anexos\nlixo\n"
    assert _resumo(artefato) == "A conclusão."


# ── _DECLARACOES_RE: a seção '## Seus dossiês/instrumentos' inteira ──────────


def test_declaracoes_casa_a_secao_ate_a_proxima():
    texto = "## Seus dossiês\n| a | b |\n| 1 | 2 |\n## Próxima\nX\n"
    m = _DECLARACOES_RE.search(texto)
    assert m is not None
    assert m.group(0) == "## Seus dossiês\n| a | b |\n| 1 | 2 |\n"


def test_declaracoes_casa_instrumentos_e_vai_ate_o_fim():
    m = _DECLARACOES_RE.search("## Seus instrumentos\n| x |\n")
    assert m is not None
    assert m.group(0) == "## Seus instrumentos\n| x |\n"


def test_declaracoes_nao_casa_heading_de_outro_nivel():
    """`^##\\s+` é exato: `###` não é seção de declaração."""
    assert _DECLARACOES_RE.search("### Seus dossiês\n| x |\n") is None


def test_strip_declarations_preserva_a_prosa_e_come_a_tabela():
    """O comportamento medido em 2026-08-09: cortar o bloco inteiro apagava a
    instrução anti-confabulação de seis cards. A prosa fica; a tabela sai."""
    persona = (
        "Você é o avaliador.\n\n"
        "## Seus dossiês\n"
        "| dossiê | fatia |\n"
        "| bnpl | 2.1 |\n"
        "Sua âncora é X.\n\n"
        "## Postura\nCética.\n"
    )
    limpa = _strip_declarations(persona)
    assert "| dossiê | fatia |" not in limpa
    assert "## Seus dossiês" not in limpa
    assert "Sua âncora é X." in limpa
    assert "## Postura" in limpa


def test_strip_declarations_remove_comentario_de_autoria():
    persona = "Corpo.\n<!-- nota do designer -->\nMais corpo.\n"
    assert "nota do designer" not in _strip_declarations(persona)
