"""Caminho de RETRY de `_gerar_perfis_basicos`.

Só dispara quando o LLM falha, então nunca aparecia em teste — e é onde estava um
bug de verdade: a chamada recursiva de `_gerar_lote` era feita sem `return`, o
resultado era descartado, e a execução seguia para `for p in resultado.personas`
com `resultado` jamais atribuído. Resultado prático: a primeira falha do LLM
virava `UnboundLocalError` em vez de retry.

Estes testes cobrem os três desfechos: retry que dá certo, esgotamento das
tentativas (fallback para lista vazia) e o caminho feliz sem falha nenhuma.
"""

from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.geracao.gerador_personas import (
    GeradorPersonas,
    PersonaCountError,
)
from personas_sinteticas_quali.application.geracao import schemas_v3 as sc


def _persona_v3(nome: str = "Ana Silva"):
    """Instância mínima válida de PersonaIndividualV3 (B2C)."""
    return sc.PersonaIndividualV3(
        demografia=sc.DemografiaIndividualV3(
            nome_completo=nome,
            idade=30,
            genero="Feminino",
            profissao="Analista",
            cidade="Curitiba",
            estado="PR",
            escolaridade="Superior",
            estado_civil="Solteiro",
            classe_social="B2",
            renda_familiar="R$ 5.000",
            bairro="Batel",
            cargo="Pleno",
            tem_filhos=False,
            numero_filhos=0,
        ),
        narrativa=sc.NarrativaV3(
            frase_axioma="Sem atalhos",
            descricao="Metódica",
            ganhos=["Reconhecimento"],
            dores=["Falta de tempo"],
            necessidades=["Praticidade"],
        ),
        atributos_comportamentais=[
            sc.AtributoPersonaV3(chave="compra_online", rotulo="Compra online", valor="Sempre")
        ],
        b2b=sc.B2BPersonaV3(
            caracteristicas_empresa="N/A",
            responsabilidades_profissionais="N/A",
            processo_decisao="N/A",
            exposicao_risco="N/A",
            ambicao_evolucao="N/A",
        ),
    )


class _LLMFalhaDepoisFunciona:
    """Falha nas `n_falhas` primeiras chamadas e depois devolve `quantidade` personas."""

    def __init__(self, n_falhas: int, quantidade: int = 1):
        self.n_falhas = n_falhas
        self.quantidade = quantidade
        self.chamadas = 0

    async def structured(self, **kwargs):
        self.chamadas += 1
        if self.chamadas <= self.n_falhas:
            raise RuntimeError("LLM indisponível")
        return sc.ListaPersonasV3(
            personas=[_persona_v3(f"Persona {i}") for i in range(self.quantidade)]
        )


def _gerador(llm):
    return GeradorPersonas(camada=SimpleNamespace(_llm=llm, model="dummy"))


@pytest.mark.asyncio
async def test_retry_apos_falha_devolve_os_perfis():
    """Uma falha seguida de sucesso deve produzir perfis — não estourar.

    Com o bug do `return` faltando, isto levantava `UnboundLocalError`.
    """
    llm = _LLMFalhaDepoisFunciona(n_falhas=1, quantidade=2)
    perfis = await _gerador(llm)._gerar_perfis_basicos(quantidade=2, atributos=None)

    assert len(perfis) == 2
    assert llm.chamadas == 2  # 1 falha + 1 sucesso
    assert perfis[0]["nome_completo"] == "Persona 0"


@pytest.mark.asyncio
async def test_retry_esgotado_cai_no_fallback_vazio():
    """Falha em todas as tentativas → `_gerar_lote` devolve [], e a reconciliação
    de contagem transforma isso em PersonaCountError explícito."""
    llm = _LLMFalhaDepoisFunciona(n_falhas=99, quantidade=1)
    with pytest.raises(PersonaCountError):
        await _gerador(llm)._gerar_perfis_basicos(quantidade=1, atributos=None)


@pytest.mark.asyncio
async def test_sem_falha_nao_dispara_retry():
    """Caminho feliz: uma chamada só."""
    llm = _LLMFalhaDepoisFunciona(n_falhas=0, quantidade=3)
    perfis = await _gerador(llm)._gerar_perfis_basicos(quantidade=3, atributos=None)

    assert len(perfis) == 3
    assert llm.chamadas == 1
