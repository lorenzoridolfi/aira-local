"""Entidades de domínio: dataclasses puras (sem framework/ORM/HTTP).

O JSON rico de uma persona é carregado em `Persona.dados` (dict já parseado); a
interpretação defensiva vive em `persona_dados` e é exposta pelos métodos
`resumo()`/`detalhe()`. Regras de negócio testáveis sem infraestrutura.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Optional

from personas_sinteticas_quali.domain.errors import QuantidadeInvalida
from personas_sinteticas_quali.domain.persona_dados import perfil_detalhe, resumo_fields

# Limite de personas por requisição de geração (idêntico ao original).
MAX_PERSONAS_POR_REQUISICAO = 20


def validar_quantidade(quantidade: int, *, maximo: int = MAX_PERSONAS_POR_REQUISICAO) -> int:
    """Valida a quantidade pedida (1..maximo); levanta QuantidadeInvalida senão."""
    if not isinstance(quantidade, int) or quantidade < 1 or quantidade > maximo:
        raise QuantidadeInvalida(
            f"quantidade deve estar entre 1 e {maximo} (recebido: {quantidade!r})"
        )
    return quantidade


@dataclass(frozen=True, slots=True)
class Persona:
    id: str
    nome: Optional[str] = None
    criado_em: Optional[str] = None
    dados: dict = field(default_factory=dict)
    grupo: Optional[str] = None
    grupo_id: Optional[str] = None
    prompt_simulacao: Optional[str] = None
    user_id: Optional[str] = None
    tenant_id: Optional[str] = None

    def resumo(self) -> dict:
        """Contrato de listagem (fonte: JSON `dados`)."""
        return resumo_fields(
            self.dados, id_=self.id, nome=self.nome, criado_em=self.criado_em, grupo=self.grupo
        )

    def detalhe(self) -> dict:
        """Contrato PersonaDetalheResponse (fonte: JSON `dados`)."""
        return perfil_detalhe(
            self.dados, id_=self.id, nome=self.nome, grupo=self.grupo
        )


@dataclass(frozen=True, slots=True)
class GrupoPersona:
    id: str
    label: str
    tipo: str
    user_id: str
    criado_em: str
    description: Optional[str] = None
    tags: Optional[list] = None
    attributes: Optional[dict] = None
    participantes: Optional[int] = None
    briefing: Optional[dict] = None
    tenant_id: Optional[str] = None
    atualizado_em: Optional[str] = None


# Status de uma entrevista (coluna `status`).
# Rascunho: aberta no setup, com o questionário, e ainda não iniciada.
STATUS_RASCUNHO = "rascunho"
STATUS_PROCESSANDO = "processando"
STATUS_CONCLUIDO = "concluido"
# Terminou, mas alguma persona ficou com bloco sem resposta (truncada, JSON inválido
# ou falha da LLM): o detalhe está no status de cada persona (PC-10).
STATUS_CONCLUIDO_COM_ERROS = "concluido_com_erros"
STATUS_ERRO = "erro"


@dataclass(frozen=True, slots=True)
class Entrevista:
    id: str
    nome: Optional[str] = None
    arquivo_path: Optional[str] = None
    status: Optional[str] = None
    criado_em: Optional[str] = None
    total_personas: int = 0
    processadas: int = 0
    roteiro: Optional[dict] = None
    objetivo: Optional[str] = None
    user_id: Optional[str] = None
    tenant_id: Optional[str] = None
    deletado_em: Optional[str] = None
    tags: Optional[list] = None
    questionario: Optional[list] = None
    grupo_id: Optional[str] = None
    lote_id: Optional[str] = None
    # O que a pesquisa é, além do objetivo (PC-03): a chave do foco (ou texto livre),
    # a introdução que a validação mostra ao entrevistado e o guia do roteiro.
    foco: Optional[str] = None
    introducao: Optional[str] = None
    guia: Optional[dict] = None


@dataclass(frozen=True, slots=True)
class RespostaEntrevista:
    id: str
    entrevista_id: Optional[str] = None
    persona_id: Optional[str] = None
    bloco: Optional[str] = None
    pergunta: Optional[str] = None
    resposta: Optional[str] = None
    criado_em: Optional[str] = None


@dataclass(frozen=True, slots=True)
class SinteseEntrevista:
    id: str
    entrevista_id: Optional[str] = None
    bloco: Optional[str] = None
    sintese: Optional[str] = None
    citacoes: Optional[list] = None
    criado_em: Optional[str] = None


@dataclass(frozen=True, slots=True)
class SintesePergunta:
    id: str
    entrevista_id: Optional[str] = None
    bloco: Optional[str] = None
    pergunta: Optional[str] = None
    sintese: Optional[str] = None
    criado_em: Optional[str] = None


@dataclass(frozen=True, slots=True)
class SinteseGeral:
    id: str
    entrevista_id: Optional[str] = None
    payload: Optional[dict] = None
    criado_em: Optional[str] = None


@dataclass(frozen=True, slots=True)
class EntrevistaPersonaStatus:
    id: str
    entrevista_id: Optional[str] = None
    persona_id: Optional[str] = None
    persona_nome: Optional[str] = None
    status: Optional[str] = None
    iniciado_em: Optional[str] = None
    concluido_em: Optional[str] = None
    erro: Optional[str] = None


@dataclass(frozen=True, slots=True)
class PreviewPersona:
    id: str
    perfil: dict = field(default_factory=dict)
    criado_em: Optional[str] = None
    instrucoes: Optional[str] = None
    grupo: Optional[str] = None
    user_id: Optional[str] = None
    tenant_id: Optional[str] = None
