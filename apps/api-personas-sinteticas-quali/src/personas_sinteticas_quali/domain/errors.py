"""Erros de negócio. A camada HTTP os traduz para status codes (error_handlers).

Mapa de tradução (ver design.md §2 e adapters/http/error_handlers.py):
    *NaoEncontrada            -> 404
    PersonaEmEntrevistaAtiva  -> 409 (carrega a lista bloqueada)
    LimiteCapacidadeAtingido  -> 422 (carrega recurso/limite/em_uso)
    QuantidadeInvalida        -> 400
    PayloadVazio              -> 400
    RoteiroVazio              -> 422
    ProviderNaoConfigurado    -> 422
    RegraDominio              -> 422
    TicketInvalido            -> 401
    TicketDeOutroJob          -> 403
    DependenciaIndisponivel   -> 503
    FilaNaoConfigurada        -> 503
    FalhaAoPublicar           -> 502
    TenantNaoResolvido        -> 500
    RelatorioIndisponivel     -> 404
"""

from __future__ import annotations


class DomainError(Exception):
    """Base para todos os erros de domínio."""


class PersonaNaoEncontrada(DomainError):
    pass


class GrupoNaoEncontrado(DomainError):
    pass


class EntrevistaNaoEncontrada(DomainError):
    pass


class PreviewNaoEncontrado(DomainError):
    pass


class RelatorioIndisponivel(DomainError):
    """O grupo existe, mas não tem chamadas de LLM registradas — mapeia para 404."""


class QuantidadeInvalida(DomainError):
    pass


class PayloadVazio(DomainError):
    pass


class RoteiroVazio(DomainError):
    pass


class ProviderNaoConfigurado(DomainError):
    pass


class RegraDominio(DomainError):
    """Violação genérica de regra de negócio (ex.: tipo de grupo inválido)."""


class TenantNaoResolvido(DomainError):
    """Escrita sem tenant e sem dono resolvível — mapeia para 500.

    Falha ALTO de propósito. O antecessor deste erro era um `or DEV_TENANT_ID`
    silencioso, e foi ele que jogou 100% do acervo no tenant constante de dev:
    a escrita "funcionava", só que no balde errado, e nenhuma tela acusava
    porque persona e preview são lidas por `user_id`. Gravar no tenant errado é
    pior do que não gravar — quem descobre é o próximo isolamento por tenant.

    500 e não 4xx: quando isto acontece o request trazia identidade válida (a
    auth já respondeu 401 caso contrário); o que faltou foi o servidor conseguir
    ligar o dono a um tenant.
    """


class TicketInvalido(DomainError):
    """Ticket SSE inválido, sem claims obrigatórias ou já usado."""


class TicketDeOutroJob(DomainError):
    """Ticket válido, mas emitido para outro `job_id` — mapeia para 403.

    Separado de `TicketInvalido` (401) de propósito: a credencial é boa, o que
    falta é autorização para ESTE job. Colapsar os dois em 401 faria o cliente
    tentar renovar um ticket que já é válido.
    """


class DependenciaIndisponivel(DomainError):
    """Falha transitória de infraestrutura (banco/Redis) — mapeia para 503/502."""


class FilaNaoConfigurada(DomainError):
    """A fila de orquestração não tem URL configurada — mapeia para 503.

    Sem isto o disparo respondia 202 com um `job_id` que nunca seria processado:
    `send_message` com `QueueUrl=""` não é erro de rede, é publicação no vazio.
    Erro de CONFIGURAÇÃO (secret ausente), não falha transitória — por isso é um
    tipo próprio e não `DependenciaIndisponivel`.
    """


class FalhaAoPublicar(DomainError):
    """A publicação na fila de orquestração falhou — mapeia para 502.

    Distinto de `FilaNaoConfigurada`: aqui existe fila e o SQS recusou/não
    respondeu. Em ambos os casos o `job_id` NÃO chega ao cliente.
    """


class LimiteCapacidadeAtingido(DomainError):
    """O pedido passa do teto de Capacidade do tenant — mapeia para 422.

    Carrega o recurso, o teto e o uso atual para o corpo da resposta; a mensagem
    é a que o front mostra ao usuário.
    """

    def __init__(self, recurso: str, limite: int, em_uso: int, message: str) -> None:
        self.recurso = recurso
        self.limite = limite
        self.em_uso = em_uso
        super().__init__(message)


class PersonaEmEntrevistaAtiva(DomainError):
    """Exclusão bloqueada por persona(s) em pesquisa ativa — mapeia para 409.

    Carrega os ids/nomes bloqueados para o corpo da resposta.
    """

    def __init__(
        self,
        personas_bloqueadas: list | None = None,
        entrevistas_ativas: list | None = None,
        message: str | None = None,
    ) -> None:
        self.personas_bloqueadas = personas_bloqueadas or []
        self.entrevistas_ativas = entrevistas_ativas or []
        super().__init__(message or "persona(s) em pesquisa ativa")
