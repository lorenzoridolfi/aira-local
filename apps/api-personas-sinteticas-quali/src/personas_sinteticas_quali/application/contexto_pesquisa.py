"""O que a pesquisa é: objetivo, foco, introdução e guia (PC-03, PC-05, PC-07).

O usuário define o objetivo e o foco no setup; nos focos de validação o gerador de
roteiro escreve também a introdução (a marca, o conceito ou a proposta que o
entrevistado avalia) e o guia. Os quatro são gravados na entrevista e chegam a dois
lugares:

- à entrevista de cada persona (`textos_da_entrevista`): o foco legível, o material
  apresentado ANTES das perguntas e o guia como orientação de condução;
- às sínteses de bloco e de pergunta (`bloco_contexto_sintese`).

Só entra o que tem valor: pesquisa antiga, sem foco nem introdução, monta os mesmos
textos de antes (só o objetivo, quando houver).
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Optional

from personas_sinteticas_quali.application.questionario_focos import obter_foco

# Teto do guia renderizado na mensagem: ele orienta, não pode virar o prompt.
_MAX_ITENS_GUIA = 12
_MAX_FOLLOW_UPS = 3


def _texto(valor: Any) -> str:
    return valor.strip() if isinstance(valor, str) else ""


@dataclass(frozen=True)
class ContextoDaPesquisa:
    objetivo: str = ""
    # A chave do catálogo `FOCOS` (o que o front manda) ou texto livre.
    foco: str = ""
    introducao: str = ""
    guia: Optional[dict] = None

    @classmethod
    def de(
        cls,
        objetivo: Optional[str] = None,
        foco: Optional[str] = None,
        introducao: Optional[str] = None,
        guia: Any = None,
    ) -> "ContextoDaPesquisa":
        return cls(
            objetivo=_texto(objetivo),
            foco=_texto(foco),
            introducao=_texto(introducao),
            guia=guia if isinstance(guia, dict) and guia else None,
        )

    @classmethod
    def da_entrevista(cls, entrevista: Any) -> "ContextoDaPesquisa":
        """Lê das colunas da entrevista gravada; entrevista ausente → contexto vazio."""
        if entrevista is None:
            return cls()
        return cls.de(
            getattr(entrevista, "objetivo", None),
            getattr(entrevista, "foco", None),
            getattr(entrevista, "introducao", None),
            getattr(entrevista, "guia", None),
        )

    @property
    def rotulo_foco(self) -> str:
        """O nome do foco no catálogo; foco desconhecido entra como o texto que veio."""
        f = obter_foco(self.foco) if self.foco else None
        return f.nome if f else self.foco

    @property
    def vazio(self) -> bool:
        return not (self.objetivo or self.foco or self.introducao or self.guia)


# ── Entrevista ───────────────────────────────────────────────────────────────


def _fundo_do_grupo(persona_dados: Any) -> list[str]:
    """Contexto do produto e resumo do grupo que a geração carimbou na persona.

    Fonte: `dados_completos` da persona (`contexto_produto_servico`, `resumo_grupo`),
    gravados por `_agregar_metadata` na geração; persona antiga pode tê-los só dentro
    de `perfil_basico`. `perfil_grupo` (o briefing do público) fica DE FORA de
    propósito: a persona já é esse público, e foi esse texto que vazou como "tema"
    da pesquisa no prompt antigo (PC-12).
    """
    if not isinstance(persona_dados, dict):
        return []
    perfil = persona_dados.get("perfil_basico")
    perfil = perfil if isinstance(perfil, dict) else {}

    def _ler(chave: str) -> str:
        return _texto(persona_dados.get(chave)) or _texto(perfil.get(chave))

    linhas = []
    produto = _ler("contexto_produto_servico")
    if produto:
        linhas.append(f"- Produto ou serviço em questão: {produto}")
    resumo = _ler("resumo_grupo")
    if resumo:
        linhas.append(f"- Sobre o grupo de que você faz parte: {resumo}")
    return linhas


def _normalizar(texto: str) -> str:
    return " ".join(texto.lower().split())


def _follow_ups_por_pergunta(guia: dict) -> dict[str, list[str]]:
    """Pergunta (normalizada) → follow-ups do guia exploratório."""
    achados: dict[str, list[str]] = {}

    def _visitar(item: Any) -> None:
        if not isinstance(item, dict):
            return
        pergunta = _texto(item.get("pergunta"))
        follow = [f.strip() for f in item.get("follow_ups") or [] if isinstance(f, str) and f.strip()]
        if pergunta and follow:
            achados[_normalizar(pergunta)] = follow[:_MAX_FOLLOW_UPS]

    for item in guia.get("introducao_aquecimento") or []:
        _visitar(item)
    for secao in guia.get("exploracao_principal") or []:
        if not isinstance(secao, dict):
            continue
        for item in secao.get("perguntas_amplas") or []:
            _visitar(item)
        _visitar(secao.get("mergulho_profundo"))
        for item in secao.get("perguntas_adicionais") or []:
            _visitar(item)
    return achados


def _orientacao_do_guia(guia: Optional[dict], perguntas: list[dict]) -> list[str]:
    """O guia como orientação de condução: o que a pesquisa quer aprofundar.

    Usa o que o guia exploratório tem de próprio — perguntas de pesquisa, tópicos-chave
    e os follow-ups das perguntas deste bloco. O guia da validação repete os blocos do
    questionário e a introdução (que já vai como material), então não acrescenta linha.
    """
    if not guia:
        return []
    linhas: list[str] = []
    pesquisa = [p.strip() for p in guia.get("perguntas_pesquisa") or [] if isinstance(p, str) and p.strip()]
    if pesquisa:
        linhas.append("O que a pesquisa quer descobrir:")
        linhas += [f"- {p}" for p in pesquisa[:_MAX_ITENS_GUIA]]
    topicos = []
    for t in guia.get("topicos_chave") or []:
        if isinstance(t, dict) and _texto(t.get("topico")):
            desc = _texto(t.get("descricao"))
            topicos.append(f"- {_texto(t.get('topico'))}" + (f": {desc}" if desc else ""))
    if topicos:
        linhas.append("Tópicos que o entrevistador quer cobrir:")
        linhas += topicos[:_MAX_ITENS_GUIA]
    follow = _follow_ups_por_pergunta(guia)
    aprofundar = []
    for p in perguntas:
        f = follow.get(_normalizar(p.get("pergunta", "")))
        if f:
            aprofundar.append(f"- Em \"{p['pergunta']}\": {'; '.join(f)}")
    if aprofundar:
        linhas.append("Pontos que o entrevistador costuma aprofundar nestas perguntas:")
        linhas += aprofundar
    return linhas


def textos_da_entrevista(
    contexto: ContextoDaPesquisa, persona_dados: Any, perguntas: list[dict]
) -> list[str]:
    """As seções de contexto da mensagem da entrevista, na ordem em que entram.

    Cada seção só aparece quando tem valor. O material apresentado vem por último,
    logo antes das perguntas: é o que a persona "acabou de ver".
    """
    secoes: list[str] = []
    linhas_pesquisa = []
    if contexto.objetivo:
        linhas_pesquisa.append(f"Esta pesquisa quer entender: {contexto.objetivo}")
    if contexto.rotulo_foco:
        linhas_pesquisa.append(f"Foco da pesquisa: {contexto.rotulo_foco}")
    if contexto.objetivo and contexto.rotulo_foco:
        linhas_pesquisa.append(
            "Você não precisa falar desse objetivo nem do foco; eles só dizem o que "
            "importa nas suas respostas."
        )
    elif linhas_pesquisa:
        qual = "desse objetivo" if contexto.objetivo else "desse foco"
        linhas_pesquisa.append(
            f"Você não precisa falar {qual}; ele só diz o que importa nas suas respostas."
        )
    if linhas_pesquisa:
        secoes.append("\n".join(linhas_pesquisa))

    fundo = _fundo_do_grupo(persona_dados)
    if fundo:
        secoes.append(
            "FUNDO (o que você já sabe do assunto; não precisa citar):\n" + "\n".join(fundo)
        )

    orientacao = _orientacao_do_guia(contexto.guia, perguntas)
    if orientacao:
        secoes.append(
            "ORIENTAÇÃO DE CONDUÇÃO (é do entrevistador, não foi mostrada a você; "
            "só indica onde a conversa quer chegar):\n" + "\n".join(orientacao)
        )

    if contexto.introducao:
        secoes.append(
            "MATERIAL APRESENTADO (o entrevistador mostrou isto a você antes das perguntas):\n"
            f'"""\n{contexto.introducao}\n"""'
        )
    return secoes


# ── Síntese ──────────────────────────────────────────────────────────────────


def bloco_contexto_sintese(contexto: ContextoDaPesquisa) -> str:
    """O bloco "CONTEXTO DA PESQUISA" dos prompts de síntese; vazio sem nada a dizer.

    Termina com linha em branco para ser prefixado direto ao prompt.
    """
    if contexto.vazio:
        return ""
    linhas = ["CONTEXTO DA PESQUISA:"]
    if contexto.objetivo:
        linhas.append(f"- Objetivo: {contexto.objetivo}")
    if contexto.rotulo_foco:
        linhas.append(f"- Foco: {contexto.rotulo_foco}")
    if contexto.introducao:
        linhas.append(f"- Material apresentado aos entrevistados antes das perguntas:\n{contexto.introducao}")
    if len(linhas) == 1:
        return ""
    linhas.append("Leia as respostas à luz desse contexto.")
    return "\n".join(linhas) + "\n\n"
