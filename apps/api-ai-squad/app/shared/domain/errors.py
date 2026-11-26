"""Base business errors shared by every module.

The HTTP layer maps them to RFC 9457 responses (not found → 404, invalid transition and
conflicts → 409, validation → 422, payload too large → 413, unsupported media type → 415,
bad request → 400, unauthorized → 401, forbidden → 403, upstream → 502, unavailable → 503).
Messages are safe to show to API clients: never put secrets or document contents in them.
"""


class DomainError(Exception):
    """Root of every business error."""

    code: str = "domain_error"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message

    def extensions(self) -> dict[str, object]:
        """Extra members of the RFC 9457 body (e.g. the items that block an archive).

        Empty by default; a module error overrides it with client-safe data only."""
        return {}


class NotFoundError(DomainError):
    code = "not_found"


class ValidationError(DomainError):
    code = "validation_error"


class ConflictError(DomainError):
    code = "conflict"


class InvalidTransitionError(ConflictError):
    code = "invalid_transition"


class ConcurrentModificationError(ConflictError):
    """The aggregate changed since it was read (optimistic locking on ``version``)."""

    code = "concurrent_modification"


class LeaseLostError(ConflictError):
    """This instance no longer owns the run lease (fencing on ``lease_owner``)."""

    code = "lease_lost"


class PayloadTooLargeError(DomainError):
    code = "payload_too_large"


class UnsupportedMediaTypeError(DomainError):
    """The body is of a kind the route does not accept (e.g. an attachment that is not PDF,
    DOCX, Markdown or plain text)."""

    code = "unsupported_media_type"


class BadRequestError(DomainError):
    """The request lacks a context the route needs and the caller can supply (e.g. an
    ``mjv-admin`` without ``x-customer-id`` on a route that reads one client's data)."""

    code = "bad_request"


class ForbiddenError(DomainError):
    code = "forbidden"


class UnauthorizedError(DomainError):
    """The caller is not authenticated: missing, malformed, expired or untrusted token."""

    code = "unauthorized"


class ServiceUnavailableError(DomainError):
    """A dependency needed to answer is unreachable right now (e.g. JWKS endpoint, event
    stream). Distinct from :class:`UnauthorizedError`: a token is never reported invalid just
    because the keys to check it could not be fetched."""

    code = "service_unavailable"


class UpstreamError(DomainError):
    """A dependency answered, but not with anything usable (e.g. the LLM failed or none of
    its choices survived validation). The message is client-safe: the provider's own error,
    which may name endpoints or models, goes to the log only."""

    code = "bad_gateway"
