"""USD cost of an LLM call, from the ``MODEL_PRICING`` table (FONTE §11).

Prices are per one million tokens and keyed by deployment (or model) name. Cached input
tokens are a subset of the input tokens and are billed at their own price.
"""

import json
import logging
from collections.abc import Mapping
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation

logger = logging.getLogger(__name__)

_MILLION = Decimal(1_000_000)
_PRICE_FIELDS = ("input_per_million", "cached_input_per_million", "output_per_million")


@dataclass(frozen=True, slots=True)
class TokenPrice:
    input_per_million: Decimal = Decimal(0)
    cached_input_per_million: Decimal = Decimal(0)
    output_per_million: Decimal = Decimal(0)

    def __post_init__(self) -> None:
        for name in _PRICE_FIELDS:
            if getattr(self, name) < 0:
                raise ValueError(f"price {name} must be >= 0")


class PriceTable:
    """Looks up the price of a deployment; an unknown one costs 0 and is warned once."""

    def __init__(self, prices: Mapping[str, TokenPrice]) -> None:
        self._prices = dict(prices)
        self._warned: set[str] = set()

    @classmethod
    def from_json(cls, raw: str) -> "PriceTable":
        """Parse ``{"<deployment>": {"input_per_million": 1.25, ...}, ...}``."""
        try:
            data = json.loads(raw) if raw.strip() else {}
        except json.JSONDecodeError as error:
            raise ValueError("MODEL_PRICING is not valid JSON") from error
        if not isinstance(data, dict):
            raise ValueError("MODEL_PRICING must be a JSON object")
        prices: dict[str, TokenPrice] = {}
        for model, entry in data.items():
            if not isinstance(entry, dict):
                raise ValueError(f"MODEL_PRICING[{model!r}] must be an object")
            unknown = set(entry) - set(_PRICE_FIELDS)
            if unknown:
                raise ValueError(f"MODEL_PRICING[{model!r}] has unknown fields: {sorted(unknown)}")
            try:
                values = {name: Decimal(str(entry.get(name, 0))) for name in _PRICE_FIELDS}
            except InvalidOperation as error:
                raise ValueError(f"MODEL_PRICING[{model!r}] has a non-numeric price") from error
            prices[str(model)] = TokenPrice(**values)
        return cls(prices)

    def cost(
        self, model: str, *, input_tokens: int, cached_tokens: int, output_tokens: int
    ) -> Decimal:
        price = self._prices.get(model)
        if price is None:
            if model not in self._warned:
                self._warned.add(model)
                logger.warning("llm_price_missing", extra={"deployment": model})
            return Decimal(0)
        cached = min(cached_tokens, input_tokens)
        uncached = input_tokens - cached
        total = (
            uncached * price.input_per_million
            + cached * price.cached_input_per_million
            + output_tokens * price.output_per_million
        )
        return total / _MILLION
