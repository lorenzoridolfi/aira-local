"""JSON value types for free-form structured fields (phase ``tasks``/``slots``, schemas)."""

type JsonValue = str | int | float | bool | list[JsonValue] | dict[str, JsonValue] | None
type JsonObject = dict[str, JsonValue]
