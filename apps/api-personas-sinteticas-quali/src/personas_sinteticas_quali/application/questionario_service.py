"""Geração de roteiro/questionário qualitativo via IA (efêmero, sem banco).

Porta services/questionario.py. Recebe o schema de saída como parâmetro (o DTO
RoteiroEstruturadoInput vive na borda HTTP) para não inverter a dependência.
"""

from __future__ import annotations

from typing import Any, List, Optional

from personas_sinteticas_quali.application.llm_usage_context import (
    OP_QUALI_QUESTIONNAIRE,
    llm_operation_scope,
)
from personas_sinteticas_quali.application.questionario_focos import Foco
from personas_sinteticas_quali.application.questionario_prompts import (
    DadosDoGrupo,
    GuiaExploratorio,
    GuiaValidacao,
    PerguntasPesquisa,
    TopicosChave,
    prompt_guia_exploratorio,
    prompt_guia_validacao,
    prompt_perguntas_pesquisa,
    prompt_topicos,
)
from personas_sinteticas_quali.ports import LLMClient

SYSTEM = (
    "Você é um especialista em pesquisa qualitativa que projeta roteiros de entrevista em "
    "profundidade. A partir de um objetivo de pesquisa, elabore um roteiro organizado em blocos "
    "temáticos, seguindo uma estrutura de funil:\n"
    "1. Um bloco de aquecimento/empatização — apresentação, rotina e rapport, começando amplo e leve.\n"
    "2. Blocos de exploração principal — derivados diretamente do objetivo, cada um aprofundando "
    "uma faceta distinta do tema.\n"
    "3. Um bloco de encerramento — fechamento; quando fizer sentido para o objetivo, use um formato "
    "projetivo de completar frases (ex.: 'X era… / X é… / X deveria ser…') para captar percepção "
    "de forma indireta.\n\n"
    "Princípios obrigatórios para as perguntas:\n"
    "- Perguntas abertas e não-indutoras: prefira 'como', 'conte', 'descreva', 'o que', 'por quê'; "
    "evite perguntas de sim/não e perguntas que já embutam a resposta esperada ou ofereçam "
    "alternativas enviesadas.\n"
    "- Linguagem leiga, do dia a dia: sem jargão corporativo, de UX ou acadêmico "
    "(evite termos como 'jornada', 'dor', 'otimizar', 'engajamento', 'fricção').\n"
    "- Ancore em experiência concreta: peça histórias, exemplos e momentos específicos do cotidiano, "
    "não opiniões abstratas.\n"
    "- Um tema por pergunta: nada de perguntas duplas ou empilhadas.\n\n"
    "Não inclua respostas, comentários ou instruções para o entrevistador — apenas os blocos e suas "
    "perguntas."
)


def _linhas_do_grupo(grupo: Optional[DadosDoGrupo]) -> List[str]:
    """Resumo, tipo, atributos e contexto do produto do grupo — os mesmos dados que o
    roteiro por foco lê (PC-11). Só o que tem valor."""
    if grupo is None:
        return []
    linhas = []
    if grupo.resumo and grupo.resumo.strip():
        linhas.append(f"- Resumo do grupo: {grupo.resumo.strip()}")
    if grupo.tipo_perfil and grupo.tipo_perfil.strip():
        linhas.append(f"- Tipo de público: {grupo.tipo_perfil.strip().upper()}")
    if grupo.atributos and grupo.atributos.strip():
        linhas.append(f"- Atributos do público: {grupo.atributos.strip()}")
    if grupo.contexto_produto and grupo.contexto_produto.strip():
        linhas.append(f"- Contexto do produto ou serviço: {grupo.contexto_produto.strip()}")
    return linhas


def _montar_user_prompt(
    objetivo: str,
    grupo_nome: Optional[str],
    contexto: Optional[List[str]],
    foco: Optional[str] = None,
    grupo: Optional[DadosDoGrupo] = None,
) -> str:
    partes = [f"OBJETIVO DA PESQUISA:\n{objetivo.strip()}"]
    if foco and foco.strip():
        partes.append(
            f"FOCO DA PESQUISA: {foco.strip()}\n"
            "Oriente os blocos de exploração principal por esse foco, sem perder o objetivo."
        )
    nome = (grupo.nome if grupo and grupo.nome else None) or grupo_nome
    if nome:
        partes.append(
            f"PÚBLICO/GRUPO ENTREVISTADO: {nome}\n"
            "Calibre o vocabulário e os exemplos das perguntas para a realidade desse público."
        )
    dados_grupo = _linhas_do_grupo(grupo)
    if dados_grupo:
        partes.append("DADOS DO GRUPO:\n" + "\n".join(dados_grupo))
    if contexto:
        partes.append("MATERIAIS DE CONTEXTO (apenas referência de tema): " + ", ".join(contexto))
    partes.append(
        "Gere o roteiro seguindo a estrutura de funil (aquecimento → exploração principal → "
        "encerramento). Use tipicamente de 4 a 7 blocos no total; a quantidade de perguntas por "
        "bloco deve acompanhar a profundidade do tema (mais curta no aquecimento e no encerramento, "
        "mais longa nos blocos de exploração principal). Dê a cada bloco um título curto e claro em "
        "'titulo_bloco' e liste apenas as perguntas em 'perguntas'."
    )
    return "\n\n".join(partes)


class QuestionarioService:
    async def gerar(
        self,
        objetivo: str,
        grupo_nome: Optional[str],
        contexto: Optional[List[str]],
        *,
        foco: Optional[str] = None,
        llm: LLMClient,
        schema: type,
        grupo: Optional[DadosDoGrupo] = None,
    ):
        """Roteiro genérico (sem foco reconhecido). `grupo`, quando há grupo no setup,
        traz os dados que o caminho com foco já usava (PC-11)."""
        messages = [
            {"role": "system", "content": SYSTEM},
            {"role": "user", "content": _montar_user_prompt(objetivo, grupo_nome, contexto, foco, grupo)},
        ]
        with llm_operation_scope(OP_QUALI_QUESTIONNAIRE):
            return await llm.structured(messages, schema)

    async def gerar_por_foco(
        self,
        objetivo: str,
        foco: Foco,
        grupo: DadosDoGrupo,
        *,
        llm: LLMClient,
    ) -> dict[str, Any]:
        """O roteiro do processo do foco, já no formato de blocos da tela.

        Validação é uma chamada que adapta o template. Exploratório são três em
        sequência, porque cada uma lê a saída da anterior: perguntas de
        pesquisa, depois tópicos, depois o guia. Todas contam como roteiro no
        ledger de custo.
        """
        with llm_operation_scope(OP_QUALI_QUESTIONNAIRE):
            if foco.processo == "validacao":
                guia_v = await llm.structured(
                    prompt_guia_validacao(grupo, objetivo, foco), GuiaValidacao
                )
                return {
                    "blocos": _blocos_da_validacao(guia_v),
                    "introducao": guia_v.introducao.strip() or None,
                    "guia": guia_v.model_dump(),
                }

            perguntas = await llm.structured(
                prompt_perguntas_pesquisa(grupo, objetivo, foco), PerguntasPesquisa
            )
            topicos = await llm.structured(
                prompt_topicos(grupo, objetivo, foco, perguntas.perguntas_pesquisa),
                TopicosChave,
            )
            guia_e = await llm.structured(
                prompt_guia_exploratorio(
                    grupo, objetivo, foco,
                    perguntas.perguntas_pesquisa, topicos.topicos_chave,
                ),
                GuiaExploratorio,
            )
            return {
                "blocos": _blocos_do_exploratorio(guia_e),
                "introducao": None,
                "guia": {
                    "perguntas_pesquisa": perguntas.perguntas_pesquisa,
                    "topicos_chave": [t.model_dump() for t in topicos.topicos_chave],
                    **guia_e.model_dump(),
                },
            }


def _bloco(titulo: str, perguntas: List[str]) -> Optional[dict[str, Any]]:
    limpas = [p.strip() for p in perguntas if p and p.strip()]
    titulo = titulo.strip()
    return {"titulo_bloco": titulo, "perguntas": limpas} if titulo and limpas else None


def _blocos_da_validacao(guia: GuiaValidacao) -> list[dict[str, Any]]:
    blocos = (_bloco(b.topico_nome, b.perguntas) for b in guia.blocos_perguntas)
    return [b for b in blocos if b]


def _blocos_do_exploratorio(guia: GuiaExploratorio) -> list[dict[str, Any]]:
    """Aquecimento, um bloco por tópico e encerramento.

    O tópico lê na ordem do funil: amplas, o mergulho e as adicionais. Os
    follow-ups ficam no `guia`: o questionário da tela é uma pergunta por
    linha, e o entrevistador sintético não os pede.
    """
    candidatos = [_bloco("Aquecimento", [p.pergunta for p in guia.introducao_aquecimento])]
    for secao in guia.exploracao_principal:
        perguntas = (
            [p.pergunta for p in secao.perguntas_amplas]
            + [secao.mergulho_profundo.pergunta]
            + [p.pergunta for p in secao.perguntas_adicionais]
        )
        candidatos.append(_bloco(secao.topico_nome, perguntas))
    candidatos.append(_bloco("Encerramento", guia.encerramento))
    return [b for b in candidatos if b]
