from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter

from app.shared.infrastructure.observability.tracing import configure_tracing


def test_tracer_provider_carries_service_resource() -> None:
    exporter = InMemorySpanExporter()
    provider = configure_tracing("api-ai-squad-v4", "local")
    provider.add_span_processor(SimpleSpanProcessor(exporter))

    with provider.get_tracer("test").start_as_current_span("llm.call"):
        pass

    [span] = exporter.get_finished_spans()
    assert span.name == "llm.call"
    assert span.resource.attributes["service.name"] == "api-ai-squad-v4"
    assert span.resource.attributes["deployment.environment"] == "local"
