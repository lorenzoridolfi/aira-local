"""Contratos de persistência que o núcleo exige (Protocols).

O adapter não herda de nada — só cumpre a assinatura. A application depende
DESTAS interfaces, nunca de SQLAlchemy. Todos os métodos são async e
recebem/devolvem entidades de DOMÍNIO; as consultas de projeção (read-model,
ex.: listagem de grupos com agregações do JOIN) devolvem `dict` documentado.
"""

from __future__ import annotations

from typing import Optional, Protocol, runtime_checkable

from personas_sinteticas_quali.domain.capacidade import CapacidadeTenant
from personas_sinteticas_quali.domain import (
    Entrevista,
    EntrevistaPersonaStatus,
    GrupoPersona,
    Persona,
    PreviewPersona,
    RespostaEntrevista,
    SinteseEntrevista,
    SintesePergunta,
)


@runtime_checkable
class PersonaRepository(Protocol):
    async def listar(self, user_id: str) -> list[Persona]: ...

    async def obter(self, persona_id: str, user_id: str) -> Optional[Persona]: ...

    async def por_ids(self, ids: list[str], user_id: Optional[str] = None) -> list[Persona]: ...

    async def por_grupo(self, grupo_id: str) -> list[Persona]: ...

    async def para_entrevista(
        self, tenant_id: str, persona_ids: Optional[list[str]] = None
    ) -> list[Persona]: ...

    async def escopo_de(self, persona_ids: list[str]) -> dict[str, dict]: ...

    async def criar(self, persona: Persona) -> Persona: ...
    """Persiste uma persona nova. Ver a regra de tenant em `inserir`."""

    async def inserir(self, persona: Persona) -> None: ...
    """Persiste uma persona com id pré-gerado (fluxo de job/lambda).

    Contrato de tenant (vale também para `criar`): `persona.tenant_id` é o tenant
    efetivo do request quando existe request. Quando vem vazio — o callback da
    lambda não tem um —, a implementação resolve pelo DONO em `public.users`;
    não resolvendo, levanta `TenantNaoResolvido`. O que ela nunca faz é cair num
    tenant constante: foi assim que o acervo inteiro foi parar no tenant de dev.
    """

    async def deletar(self, persona_id: str, user_id: str) -> bool: ...

    async def atualizar_grupo(
        self, persona_id: str, grupo: Optional[str], user_id: Optional[str] = None
    ) -> bool: ...

    async def atualizar_calibracao(
        self,
        persona_id: str,
        dados: dict,
        prompt_simulacao: Optional[str] = None,
        user_id: Optional[str] = None,
    ) -> None: ...

    async def bulk_delete(self, ids: list[str], user_id: Optional[str] = None) -> int: ...

    async def bulk_grupo(
        self, ids: list[str], grupo: Optional[str], user_id: Optional[str] = None
    ) -> int: ...

    async def ids_em_pesquisa_ativa(self, ids: list[str]) -> list[str]: ...
    """Subconjunto de `ids` associado a entrevistas ativas (regra do 409)."""

    async def bloqueios_em_pesquisa_ativa(self, ids: list[str]) -> dict: ...
    """Mapa persona_id → [entrevista_ids ativas] (para o corpo do 409)."""


@runtime_checkable
class GrupoRepository(Protocol):
    async def listar(self, tenant_id: str) -> list[dict]: ...
    """Projeção read-model: GrupoPersona + persona_ids/sample_count/generated_at."""

    async def obter(self, grupo_id: str, user_id: str) -> Optional[GrupoPersona]: ...

    async def obter_do_tenant(self, grupo_id: str, tenant_id: str) -> Optional[GrupoPersona]: ...
    """O grupo pelo tenant, não pelo criador: quem roda a pesquisa pode não ser quem criou o grupo."""

    async def criar(self, grupo: GrupoPersona) -> GrupoPersona: ...

    async def atualizar(
        self,
        grupo_id: str,
        tenant_id: str,
        *,
        label: Optional[str] = None,
        description: Optional[str] = None,
        tags: Optional[list] = None,
        attributes: Optional[dict] = None,
    ) -> Optional[GrupoPersona]: ...
    """Atualiza label/description/tags/attributes. Escopo por tenant: grupos são
    recursos compartilhados no tenant (qualquer membro gerencia, não só o criador)."""

    async def deletar(self, grupo_id: str, tenant_id: str) -> bool: ...

    async def entrevistas_ativas_do_grupo(self, grupo_id: str) -> list[str]: ...
    """Ids de entrevistas ativas com personas do grupo (regra do 409 no delete)."""


@runtime_checkable
class PreviewRepository(Protocol):
    async def salvar(
        self,
        perfis: list[dict],
        *,
        instrucoes: Optional[str] = None,
        grupo: Optional[str] = None,
        user_id: Optional[str] = None,
        tenant_id: Optional[str] = None,
    ) -> None: ...
    """Substitui os previews do usuário pelos `perfis` dados."""

    async def listar(self, user_id: str) -> list[PreviewPersona]: ...

    async def atualizar(self, preview_id: str, perfil: dict, user_id: str) -> bool: ...

    async def deletar(self, preview_id: str, user_id: str) -> bool: ...

    async def limpar(self, user_id: str) -> int: ...


class EntrevistaRepository(Protocol):
    """CRUD de entrevistas + status por persona + respostas (portado de db.py)."""

    async def listar(self, tenant_id: str) -> list[Entrevista]: ...
    async def obter(self, entrevista_id: str, user_id: str) -> Optional[Entrevista]: ...
    async def obter_por_tenant(self, entrevista_id: str, tenant_id: str) -> Optional[Entrevista]: ...
    async def existe(self, entrevista_id: str, tenant_id: Optional[str] = None) -> bool: ...
    """Com `tenant_id`, o rascunho vivo deste tenant não conta como ocupado."""
    async def progresso(self, entrevista_id: str, user_id: str) -> Optional[dict]: ...
    async def criar(self, entrevista: Entrevista) -> None: ...
    async def promover_ou_criar(self, entrevista: Entrevista) -> Optional[Entrevista]: ...
    """Devolve a entrevista como ficou gravada (com o que o rascunho já tinha)."""
    async def salvar_questionario_rascunho(
        self,
        entrevista_id: str,
        tenant_id: str,
        questionario: list,
        *,
        roteiro_gerado: Optional[dict] = None,
    ) -> bool: ...
    async def descartar_rascunho(self, entrevista_id: str, tenant_id: str) -> bool: ...
    async def listar_com_questionario(
        self, tenant_id: str, limite: int = 50
    ) -> list[Entrevista]: ...
    async def atualizar_status(
        self,
        entrevista_id: str,
        *,
        status: Optional[str] = None,
        total_personas: Optional[int] = None,
        processadas: Optional[int] = None,
    ) -> None: ...
    async def incrementar_processadas(self, entrevista_id: str) -> None: ...
    async def atualizar(
        self,
        entrevista_id: str,
        tenant_id: str,
        *,
        nome: Optional[str] = None,
        roteiro: Optional[dict] = None,
        tags: Optional[list] = None,
        questionario: Optional[list] = None,
    ) -> Optional[Entrevista]: ...
    async def soft_delete(self, entrevista_id: str, tenant_id: str) -> bool: ...
    async def deletar(self, entrevista_id: str, user_id: str) -> bool: ...
    async def grupos_da_entrevista(self, entrevista_id: str) -> list[str]: ...
    async def grupos_das_entrevistas(self, entrevista_ids: list[str]) -> dict[str, dict]: ...
    """{entrevista_id: {id, label, tipo}} — o grupo de cada card da lista."""

    async def criar_status_persona(
        self, entrevista_id: str, persona_id: str, persona_nome: str
    ) -> None: ...
    async def atualizar_status_persona(
        self, entrevista_id: str, persona_id: str, status: str, erro: Optional[str] = None
    ) -> None: ...
    async def status_personas(self, entrevista_id: str) -> list[EntrevistaPersonaStatus]: ...

    async def inserir_respostas(
        self, entrevista_id: str, persona_id: str, respostas: list
    ) -> None: ...
    async def blocos(self, entrevista_id: str) -> list[str]: ...
    async def respostas_por_bloco(
        self, entrevista_id: str, bloco: str, limit: Optional[int] = None
    ) -> list[dict]: ...
    """TODAS as respostas do bloco (paginadas até o fim, ordem determinística),
    como dicts enriquecidos {pergunta, resposta, persona_id, persona_nome}."""
    async def respostas_paginadas(
        self,
        entrevista_id: str,
        bloco: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
        user_id: Optional[str] = None,
    ) -> list[dict]: ...
    """Dicts: colunas da resposta + persona_nome + persona_dados."""
    async def count_respostas(self, entrevista_id: str, user_id: Optional[str] = None) -> int: ...
    async def count_perguntas_distintas(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> int: ...
    async def respostas_por_persona(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> list: ...
    """Lista de dicts enriquecidos (persona_nome/persona_dados), ordenada."""
    async def resultado_agregado(self, entrevista_id: str) -> Optional[dict]: ...
    """Resultado da pesquisa num round-trip (função `f_resultado_entrevista`); None se ausente."""
    async def dados_para_pdf(self, entrevista_id: str, user_id: Optional[str] = None): ...


class SettingRepository(Protocol):
    """Chave/valor da tabela `settings` (params de LLM governados pela UI)."""

    async def get(self, key: str, default: Optional[str] = None) -> Optional[str]: ...
    async def set(self, key: str, value: str) -> None: ...


class SinteseRepository(Protocol):
    """Sínteses por bloco/pergunta/geral + citações (portado de db.py)."""

    async def get_sinteses(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> list[SinteseEntrevista]: ...
    async def salvar_sintese(
        self, entrevista_id: str, bloco: str, sintese: str, citacoes: Optional[list] = None
    ) -> None: ...
    async def get_citacoes(self, entrevista_id: str, user_id: Optional[str] = None) -> dict: ...
    """Mapa {bloco: [{texto, persona_id}]}."""
    async def salvar_sintese_pergunta(
        self, entrevista_id: str, bloco: str, pergunta: str, sintese: str
    ) -> None: ...
    async def get_sinteses_perguntas(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> list[SintesePergunta]: ...
    async def salvar_sintese_geral(self, entrevista_id: str, payload: dict) -> None: ...
    async def get_sintese_geral(
        self, entrevista_id: str, user_id: Optional[str] = None
    ) -> Optional[dict]: ...


@runtime_checkable
class UserDirectory(Protocol):
    """Resolução cross-schema em `public.*` — só o que a identidade do token não dá.

    `user_id` e o tenant do usuário comum vêm dos headers do gateway (`x-user-sub`
    e `x-tenant-id`); o que sobra aqui é o cliente selecionado pelo usuário MJV.
    """

    async def mjv_atribuido(self, user_id: str, customer_id: str) -> bool: ...

    async def customer_default_mjv(self, user_id: str) -> Optional[str]: ...


@runtime_checkable
class CapacidadeTenantReader(Protocol):
    """Leitura da Capacidade do tenant e do uso que ela limita.

    `obter` lê `public.tenants` (tetos + tools); as contagens leem o schema
    `personas`. Tudo é FAIL-OPEN: falha de leitura vale "sem limite" (o
    comportamento anterior aos tetos) — o teto é comercial, e não pode derrubar
    a geração por um problema de infraestrutura.
    """

    async def obter(self, tenant_id: str) -> CapacidadeTenant: ...

    async def contar_grupos(self, tenant_id: str) -> int: ...

    async def contar_personas_do_grupo(self, grupo_id: str) -> int: ...

    async def contar_pesquisas(self, tenant_id: str) -> int:
        """Pesquisas iniciadas e não excluídas do tenant, 1 por lote (clique)."""
        ...

    async def lote_ja_contado(self, tenant_id: str, entrevista_id: str) -> bool:
        """O lote desta entrevista já tem OUTRA linha iniciada (e não excluída)?"""
        ...

    async def lote_iniciado(self, tenant_id: str, lote_id: str) -> bool:
        """O lote já tem pesquisa iniciada (e não excluída)? Então ele está
        fechado: um rascunho novo nele entraria sem consumir vaga."""
        ...
