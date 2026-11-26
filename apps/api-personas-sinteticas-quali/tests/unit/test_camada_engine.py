"""Smoke test do motor psicográfico portado (CamadaPsicografica).

Usa um dublê do port LLMClient que devolve instâncias válidas dos schemas v3.
O objetivo é exercitar as cascatas async/await de `construir_identidade_completa`
e `enriquecer_persona` — um `await` faltando transforma o resultado numa
corrotina não-consumida e quebra as asserções abaixo.
"""

import json

import pytest

from personas_sinteticas_quali.application.geracao.camada_psicografica import CamadaPsicografica
from personas_sinteticas_quali.application.geracao import schemas_v3 as sc


# --- fábrica de instâncias válidas mínimas por schema -----------------------

def _build(model):
    name = model.__name__
    if name == "RespostaTimelineV3":
        return sc.RespostaTimelineV3(
            timeline=[sc.EventoTimelineV3(
                ano=2004, evento_tipo="Professional",
                descricao="Começou a estagiar na Petrobras.",
                impacto_emotional="Sentiu orgulho.", axioma_formado="Trabalho dignifica.",
            )],
            status_atual="Estável na carreira.",
            relacionamentos_importantes=[sc.RelacionamentoV3(
                nome="Ana", relacao="Mãe", dinamica="Apoio incondicional.")],
            contexto_cultural=sc.ContextoCulturalV3(
                geracao="Millennial", referencias=["Rock nacional"], slang_origem="uai"),
            arco_na_categoria=[
                sc.FaseArcoCategoria(fase="passado", descricao="Descoberta.", gatilho="Amigo."),
                sc.FaseArcoCategoria(fase="presente", descricao="Uso regular.", gatilho="Rotina."),
                sc.FaseArcoCategoria(fase="tendencia", descricao="Redução.", gatilho="Preço."),
            ],
            episodio_marcante_categoria=sc.EpisodioMarcante(
                descricao="Comprou na Casas Bahia.", resultado="Deu certo.",
                registro_emocional="positivo", impacto_no_comportamento="Passou a confiar."),
        )
    if name == "PersonalidadeOutput":
        return sc.PersonalidadeOutput(
            estilo_comunicacao=sc.EstiloComunicacao(
                tom_base="direto", faixa_formalidade=[0.3, 0.6], qualia=["seco", "objetivo"]),
            tomada_decisao=sc.TomadaDecisao(
                tolerancia_risco="Média", nivel_paciencia="Média",
                estilo="Satisfeito", racionalidade="Misto"),
            valores_schwartz=["Segurança", "Tradição"],
        )
    if name == "AxiomasOutput":
        return sc.AxiomasOutput(
            valores_centrais=["família"], anti_valores=["mentira"],
            declaracao_visao_mundo="A vida é feita de escolhas simples.",
            principios_eticos=["honestidade"], prioridades_vida=["saúde"],
            visao_politica="Preocupa-se com o que afeta o bairro e o bolso no dia a dia.",
            dimensao_intima_cultural="Encontra sentido na igreja do bairro aos domingos.",
            estilo_vida="Gasta pouco, prioriza a casa e passeios simples aos finais de semana.",
        )
    if name == "ConhecimentoOutput":
        return sc.ConhecimentoOutput(
            expert_topics=["manutenção de carro"], intermediate_topics=["cozinha"],
            ignorant_topics=["criptomoedas"], learning_velocity="Média",
            nivel_consciencia_marca="Casual", experiencia_previa=["troca de óleo"],
            educacao_financeira="Controla o orçamento no caderninho.",
        )
    if name == "AncorasContextoOutput":
        return sc.AncorasContextoOutput(
            lugares_frequentes=[sc.LugarFrequente(
                nome="Mercado São Jorge", contexto="Compras da semana.", frequencia="semanal")],
            objetos_pessoais=[sc.ObjetoPessoal(objeto="chaveiro", significado="do pai")],
            memorias_episodicas=[sc.MemoriaEpisodica(
                descricao="Cheiro de pão na padaria da esquina.",
                periodo="infância", emocao_dominante="nostalgia")],
            referencias_pessoais=[sc.ReferenciaPessoal(tipo="vizinho", influencia="conselhos")],
        )
    if name == "MapaIgnoranciaOutput":
        return sc.MapaIgnoranciaOutput(
            dominios_de_dominio=[sc.DominioConhecimento(
                topico="futebol", nivel="usuario_avancado", justificativa="Torcedor.")],
            dominios_de_ignorancia=[sc.DominioIgnorancia(
                topico="investimentos", tipo_ignorancia="parcial", como_reage="Muda de assunto.")],
            contradicoes_probables=["diz economizar mas parcela tudo"],
            crencas_erradas=[sc.CrencaErrada(crenca="poupança rende muito", realidade="rende pouco")],
        )
    if name == "HierarquiaMidiaOutput":
        return sc.HierarquiaMidiaOutput(
            plataforma_principal=sc.PlataformaPrincipal(
                nome="WhatsApp", tempo_diario_estimado="2h",
                contexto_fisico_primario="ônibus", conteudo_preferido=["grupos", "áudios"]),
            plataformas_secundarias=[sc.PlataformaSecundaria(
                nome="YouTube", tempo_diario_estimado="1h", contexto_fisico="sofá", funcao="lazer")],
            contextos_de_uso=[sc.ContextoUso(
                atividade="dirigindo", midia_escolhida="rádio", motivo="mãos ocupadas")],
            condicoes_de_fallback=[sc.CondicaoFallback(
                situacao="sem net", alternativa="rádio", frequencia="às vezes")],
            ausencias_notaveis=["TikTok"],
            tempo_total_diario_estimado="4h",
        )
    raise AssertionError(f"schema não previsto no dublê: {name}")


class _FakeLLM:
    """Dublê do port LLMClient (personas_sinteticas_quali.ports.LLMClient)."""

    model = "gpt-4o"

    def is_reasoning(self) -> bool:
        return False

    async def chat(self, messages, *, temperature=None, max_tokens=None,
                   json_mode=False, retries=3) -> str:
        return json.dumps({"respostas": {"p_demografia_1": "35 anos, homem, SP"}})

    async def structured(self, messages, response_model, *, temperature=None, retries=3):
        return _build(response_model)


def _perfil():
    return {
        "nome_completo": "Manoel Silva",
        "idade": 42,
        "genero": "Masculino",
        "cidade": "Curitiba",
        "estado": "PR",
        "bairro": "Boa Vista",
        "profissao": "Motorista",
        "cargo": "",
        "escolaridade": "Ensino Médio",
        "classe_social": "C1",
        "renda_familiar": "R$ 4.000",
        "estado_civil": "Casado",
        "tem_filhos": True,
        "numero_filhos": 2,
        "frase_axioma": "O combinado não sai caro.",
        "descricao": "Motorista de aplicativo.",
        "ganhos": ["autonomia"],
        "dores": ["trânsito"],
        "necessidades": ["renda estável"],
        "tipo_publico": "B2C",
    }


async def test_construir_identidade_completa_awaits_cascade():
    camada = CamadaPsicografica(_FakeLLM())
    identidade = await camada.construir_identidade_completa(_perfil())

    assert isinstance(identidade, dict)
    core = identidade["identity_core"]
    for chave in ("demographics", "narrative_bio", "psychometrics", "axioms", "knowledge_domain"):
        assert isinstance(core[chave], dict), f"{chave} não é dict — provável await faltando"

    # valores vindos dos schemas (garante que o structured foi de fato consumido)
    assert core["narrative_bio"]["status_atual"] == "Estável na carreira."
    assert core["psychometrics"]["ocean_big_five"]  # injetado por construir_identidade_completa
    assert core["axioms"]["valores_centrais"] == ["família"]
    assert core["knowledge_domain"]["expert_topics"] == ["manutenção de carro"]


async def test_enriquecer_persona_awaits_calibracao():
    camada = CamadaPsicografica(_FakeLLM())
    calib = await camada.enriquecer_persona(_perfil(), tema="consumo de mídia")

    assert isinstance(calib, dict)
    for chave in ("perfil_voz", "ancoras_contexto", "mapa_ignorancia", "hierarquia_midia"):
        assert isinstance(calib[chave], dict) and calib[chave], f"{chave} vazio — provável await faltando"

    assert calib["ancoras_contexto"]["lugares_frequentes"][0]["nome"] == "Mercado São Jorge"
    assert calib["hierarquia_midia"]["plataforma_principal"]["nome"] == "WhatsApp"
