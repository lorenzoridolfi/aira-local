"""A entrada do resumo encolhe o briefing, nunca o que as etapas geraram."""

import json

from personas_sinteticas_quali.application.geracao.entrada_do_resumo import (
    LINHAS_OMITIDAS,
    LITERAL_OMITIDO,
    cortar_por_linha,
    montar_entrada_do_resumo,
    sem_literais,
)

MARCA = "[Fórum público, 03/2026, B, relato]"
LINHA_COM_CITACAO = (
    f'- Entrega: "o pedido chega sempre depois do horário combinado com a loja" {MARCA}'
)


def _dump(contexto: str) -> dict:
    return {
        "perfil": {"nome_completo": "Ana Souza", "contexto_produto_servico": contexto},
        "identidade": {"narrative_bio": "IDENTIDADE-PRESENTE " * 20},
        "calibracao": {"perfil_voz": "CALIBRACAO-PRESENTE " * 20},
    }


def test_entrada_curta_sai_igual_ao_json_de_sempre():
    dump = _dump(LINHA_COM_CITACAO)
    assert montar_entrada_do_resumo(dump) == json.dumps(dump, ensure_ascii=False, indent=2)


def test_citacao_sai_e_marca_de_fonte_fica():
    texto = sem_literais(LINHA_COM_CITACAO)
    assert "horário combinado" not in texto
    assert LITERAL_OMITIDO in texto
    assert MARCA in texto


def test_aspas_curtas_sao_nome_de_coisa_e_ficam():
    linha = f'- Momentos: "Meus pedidos" e "fim do mês" {MARCA}'
    assert sem_literais(linha) == linha


def test_citacao_nunca_engole_marca_entre_duas_aspas():
    linha = f'"Meus pedidos" {MARCA} e depois "outra coisa curta"'
    assert MARCA in sem_literais(linha)


def test_briefing_longo_nao_empurra_identidade_e_calibracao_para_fora():
    contexto = "\n".join([LINHA_COM_CITACAO] * 400)  # ~50 mil caracteres
    saida = montar_entrada_do_resumo(_dump(contexto), limite=14000)

    assert len(saida) <= 14000
    lido = json.loads(saida)  # o corte antigo deixava o JSON quebrado
    assert "IDENTIDADE-PRESENTE" in lido["identidade"]["narrative_bio"]
    assert "CALIBRACAO-PRESENTE" in lido["calibracao"]["perfil_voz"]
    contexto_lido = lido["perfil"]["contexto_produto_servico"]
    assert "horário combinado" not in contexto_lido
    assert contexto_lido.endswith(LINHAS_OMITIDAS)
    assert MARCA in contexto_lido


def test_paragrafo_unico_e_cortado_na_palavra_e_nao_some():
    contexto = " ".join(["cliente compra pelo aplicativo no fim do mês"] * 600)
    saida = json.loads(montar_entrada_do_resumo(_dump(contexto), limite=14000))

    contexto_lido = saida["perfil"]["contexto_produto_servico"]
    assert contexto_lido.startswith("cliente compra pelo aplicativo")
    assert contexto_lido.endswith(" " + LINHAS_OMITIDAS)
    assert len(contexto_lido) > 5000


def test_corte_na_palavra_nao_deixa_marca_pela_metade():
    linha = "texto antes " + MARCA + " texto depois"
    cortada = cortar_por_linha(linha, len("texto antes [Fórum") + 6)
    assert cortada == "texto antes " + LINHAS_OMITIDAS


def test_tirar_as_citacoes_basta_quando_couber():
    contexto = "\n".join([LINHA_COM_CITACAO] * 80)
    dump = _dump(contexto)
    sem_cit = len(json.dumps(_dump(sem_literais(contexto)), ensure_ascii=False, indent=2))
    saida = json.loads(montar_entrada_do_resumo(dump, limite=sem_cit))
    assert saida["perfil"]["contexto_produto_servico"] == sem_literais(contexto)


def test_corte_por_linha_guarda_linhas_inteiras():
    texto = "linha um\nlinha dois\nlinha três"
    assert cortar_por_linha(texto, 22) == "linha um\n" + LINHAS_OMITIDAS
    assert cortar_por_linha(texto, 1000) == texto
