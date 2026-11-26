"""DTOs da borda HTTP — nunca vazam para dentro do hexágono.

Por ora contém só os contratos de health; os DTOs de personas/grupos/entrevistas
são adicionados aqui em T15 (unificando schemas.py + schemas_personas.py do
serviço original).
"""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional, Union

from pydantic import BaseModel, Field, field_validator

# Contrato de resposta do detalhe de persona — vive em schemas_v3 (cópia verbatim
# de schemas_personas.py); reexportado aqui como DTO da borda HTTP.
from personas_sinteticas_quali.application.geracao.schemas_v3 import (  # noqa: F401
    PersonaDetalheResponse,
)


class CurrentUser(BaseModel):
    """Identidade extraída dos headers do gateway (x-user-*).

    `tenant_id` é OBRIGATÓRIO: a resolução responde 401 quando não consegue
    determinar o tenant, então um `CurrentUser` sem tenant não existe. Enquanto
    era opcional, um `None` atravessava até o filtro e virava `tenant IS NULL` —
    lista vazia em vez de erro.
    """

    sub: str
    email: str = ""
    name: str = ""
    picture: Optional[str] = None
    tenant_id: str


class HealthStatus(BaseModel):
    service: str
    status: Literal["ok", "degraded", "down"]
    timestamp: str


class ReadinessStatus(HealthStatus):
    checks: Dict[str, Literal["ok", "down"]]


# --- Personas / grupos (request DTOs) ---------------------------------------

class PersonaSavePayload(BaseModel):
    nome: str
    dados: dict


class GeradorPayload(BaseModel):
    quantidade: int
    instrucoes: str
    grupo: Optional[str] = None
    grupo_id: Optional[str] = None
    atributos: Optional[Dict[str, Any]] = None
    contexto_produto: Optional[str] = None
    perfil_personas: Optional[str] = None
    nome_grupo: Optional[str] = None
    tipo_publico: Optional[str] = None
    # BG-01 — vindos da resposta da Fase 1; opcionais (payload antigo segue válido).
    resumo_grupo: Optional[str] = None
    resumo_contexto_produto: Optional[str] = None


class AtributosPayload(BaseModel):
    quantidade: int
    instrucoes: str
    tipo_publico: Optional[str] = None
    nome_grupo: Optional[str] = None
    perfil_personas: Optional[str] = None
    contexto_produto: Optional[str] = None


class GrupoPersonaPayload(BaseModel):
    label: str = Field(..., min_length=1)
    tipo: Literal["b2b", "b2c"]
    description: Optional[str] = None
    tags: Optional[List[str]] = None
    attributes: Optional[Union[List[Dict[str, Any]], Dict[str, Any]]] = None
    participantes: Optional[int] = None
    briefing: Optional[Dict[str, Any]] = None


class GrupoPersonaUpdatePayload(BaseModel):
    label: Optional[str] = Field(None, min_length=1)
    description: Optional[str] = None
    tags: Optional[List[str]] = None
    attributes: Optional[Dict[str, Any]] = None


class PreviewUpdatePayload(BaseModel):
    perfil: Dict[str, Any]


class AtualizarGrupoPayload(BaseModel):
    grupo: Optional[str] = None


class BulkDeletePayload(BaseModel):
    ids: List[str]


class BulkGrupoPayload(BaseModel):
    ids: List[str]
    grupo: Optional[str] = None


class BulkExportPayload(BaseModel):
    ids: List[str]


# --- Entrevistas (request/response DTOs) ------------------------------------

class StatusResponse(BaseModel):
    status: str
    message: str


class BlocoRoteiroInput(BaseModel):
    """Bloco temático estruturado de um roteiro (v2)."""

    titulo_bloco: str = Field(..., min_length=1)
    perguntas: List[str] = Field(..., min_length=1)

    @field_validator("perguntas")
    @classmethod
    def _strip_e_exigir_nao_vazio(cls, v: List[str]) -> List[str]:
        limpos = [p.strip() for p in v if p and p.strip()]
        if not limpos:
            raise ValueError("bloco sem perguntas válidas")
        return limpos


class RoteiroEstruturadoInput(BaseModel):
    blocos: List[BlocoRoteiroInput] = Field(..., min_length=1)


class BlocoQuestionarioOut(BaseModel):
    titulo_bloco: str
    perguntas: List[str]


class QuestionarioDePesquisaOut(BaseModel):
    """O questionário de uma pesquisa do tenant, para reaproveitar no setup."""

    id: str
    nome: Optional[str] = None
    criado_em: Optional[str] = None
    # `{id, label, tipo}` do grupo entrevistado; None quando não há.
    grupo: Optional[dict] = None
    blocos: List[BlocoQuestionarioOut]


class IniciarEntrevistaV2Body(BaseModel):
    nome: str = "Pesquisa sem nome"
    questionario: RoteiroEstruturadoInput
    persona_ids: List[str] = Field(default_factory=list)
    # Mesmo id enviado em /questionarios/gerar. Aqui ele e ADOTADO como
    # `entrevista_id` (e portanto como `correlation_id`) quando passa nas tres
    # condicoes de RN-008; rejeitado, a rota cunha um `uuid4()` local e a
    # pesquisa roda igual, so com o custo do roteiro separado.
    pesquisa_id: Optional[str] = None


class GerarEntrevistaBody(IniciarEntrevistaV2Body):
    objetivo: Optional[str] = None
    # O que a pesquisa é, além do objetivo (PC-03). Opcionais: o front antigo segue
    # mandando o payload sem eles, e a entrevista usa o que a geração do roteiro
    # gravou no rascunho. `foco` é a chave do `FOCOS` (a mesma de
    # `GerarQuestionarioPayload.foco`); chave desconhecida vale como texto livre.
    # `introducao` e `guia` são os de `RoteiroGeradoOut`, como vieram.
    foco: Optional[str] = Field(default=None, max_length=200)
    introducao: Optional[str] = None
    guia: Optional[Dict[str, Any]] = None


class GerarQuestionarioPayload(BaseModel):
    objetivo: str = Field(..., min_length=1)
    grupo_id: Optional[str] = None
    grupo_nome: Optional[str] = None
    contexto: Optional[List[str]] = None
    # Foco escolhido no 1o passo do /quali/setup. A chave do card (`percepcao_marca`,
    # `proposta_valor`, `comportamento_consumo`, `exploracao_livre`) faz o roteiro
    # seguir o processo do foco (validacao ou exploratorio) e ler resumo, tipo,
    # atributos e contexto do grupo pelo `grupo_id`. Qualquer outro texto, como o
    # rotulo do card, entra no roteiro generico como orientacao. Opcional: um front
    # antigo segue gerando sem ele.
    foco: Optional[str] = Field(default=None, max_length=200)
    # Id da pesquisa, cunhado por `POST /personas/pesquisas/setup` e estavel
    # entre regeneracoes do roteiro deste grupo. E o `correlation_id` de todas as
    # tentativas e, mais tarde, o `entrevista_id` da pesquisa que nascer daqui —
    # e isso que faz Q1 cair no mesmo id de Q2..Q5. Opcional de proposito: um
    # front antigo continua gerando roteiro, so sem a agregacao.
    pesquisa_id: Optional[str] = None


class RoteiroGeradoOut(RoteiroEstruturadoInput):
    """O roteiro que a tela usa, mais o que o foco produziu e ela ainda nao mostra.

    `blocos` continua sendo o contrato do questionario. `introducao` e o texto
    que a validacao escreve para apresentar marca ou conceito ao entrevistado;
    `guia` e a saida completa do processo (follow-ups, perguntas de pesquisa,
    topicos), guardada para a tela crescer sem gerar de novo.
    """

    foco: Optional[str] = None
    introducao: Optional[str] = None
    guia: Optional[Dict[str, Any]] = None


class CriarPesquisaSetupBody(BaseModel):
    """Abertura da sessao de setup de UM grupo.

    O `grupo_id` nao decide nada no servidor — o mapa grupo -> id vive no front
    (D-02). Ele viaja para dar contexto ao log quando o registro degrada: sem
    ele, um `pesquisa_setup_registro_falhou` nao diz de que grupo se trata.
    """

    grupo_id: Optional[str] = None
    # Lote do clique (`POST /pesquisas/lote`). Só é gravado se o servidor o
    # reconhecer para este tenant; senão o rascunho fica sem lote.
    lote_id: Optional[str] = None


class ReservarLoteBody(BaseModel):
    """Clique em "Criar questionário"/"Usar questionário salvo". `lote_id` é o
    lote já reservado nesta sessão de setup (regeração): reaproveitado se valer."""

    lote_id: Optional[str] = None


class LoteResponse(BaseModel):
    lote_id: str


class PesquisaSetupResponse(BaseModel):
    """Id cunhado pelo servidor. Vira o `correlation_id` do roteiro e, depois, a
    PK da entrevista — por isso ele nasce aqui, e nao no cliente (D-01)."""

    pesquisa_id: str


class AtualizarEntrevistaPayload(BaseModel):
    nome: Optional[str] = Field(None, min_length=1)
    roteiro: Optional[str] = None
    # Lista vazia limpa as tags; ausente não mexe.
    tags: Optional[List[str]] = None


class EntrevistaDetalheResponse(BaseModel):
    id: str
    nome: Optional[str]
    status: Optional[str]
    criado_em: Optional[str]
    roteiro: Optional[str]
    objetivo: Optional[str] = None
    grupo: Optional[str] = None
    total_personas: int = 0
    processadas: int = 0
    tags: Optional[List[str]] = None


class TicketStreamPayload(BaseModel):
    tab_id: Optional[str] = None


class SettingsPayload(BaseModel):
    provider: Optional[str] = None
    model: Optional[str] = None
    temperature: float
    max_tokens: int
    top_p: float


class OrquestracaoPayload(BaseModel):
    quantidade: int
    instrucoes: str
    grupo: Optional[str] = None
    grupo_id: Optional[str] = None
    atributos: Optional[Dict[str, Any]] = None
    contexto_produto: Optional[str] = None
    # BG-01 — mesmos opcionais do `GeradorPayload`, repassados à lambda.
    resumo_grupo: Optional[str] = None
    nome_grupo: Optional[str] = None
    resumo_contexto_produto: Optional[str] = None
