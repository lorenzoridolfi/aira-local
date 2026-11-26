"""Every model call of the engine goes through here: one rate-limiter permit per call."""

from app.modules.orchestration.application.ports.outbound.llm import (
    LlmGateway,
    LlmRateLimiter,
    LlmRequest,
    LlmResult,
)


async def call_llm(llm: LlmGateway, limiter: LlmRateLimiter, request: LlmRequest) -> LlmResult:
    async with limiter.slot():
        return await llm.complete(request)
