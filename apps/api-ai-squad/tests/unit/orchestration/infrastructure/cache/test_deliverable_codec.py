"""Redis codec of the readout bundle and the source collection (no pickle, versioned keys)."""

import json

import pytest

from app.modules.orchestration.domain.readout_bundle import AcervoSlice, GateConfig, ReadoutBundle
from app.modules.orchestration.infrastructure.cache.deliverable_codec import (
    DELIVERABLE_CODEC_VERSION,
    decode_acervo,
    decode_bundle,
    encode_acervo,
    encode_bundle,
)
from tests.fakes.deliverable_catalog import bind_deliverable_ports

BUNDLE = ReadoutBundle(
    entry="readout-x.html",
    templates={"library/readout-x.html": "R", "readout-x.html": "R"},
    context_example={"titulo": "T", "_opcionais": [], "decisao": {"vencedora": None}},
    recipe="opportunity-committee",
    rubric="| dimensão | severidade |",
    gate=GateConfig(enabled=True, judge_model="gpt-5"),
)


def _through_json[T](value: T) -> object:
    return json.loads(json.dumps(value))


def test_bundle_round_trip() -> None:
    assert decode_bundle(_through_json(encode_bundle(BUNDLE))) == BUNDLE
    bare = ReadoutBundle(entry="e.html", templates={"e.html": ""})
    assert decode_bundle(_through_json(encode_bundle(bare))) == bare


def test_acervo_round_trip() -> None:
    slices = (AcervoSlice("setor", "a.md", "# A"), AcervoSlice("setor", "b.md", ""))
    assert decode_acervo(_through_json(encode_acervo(slices))) == slices
    assert decode_acervo([]) == ()


@pytest.mark.parametrize(
    "data",
    [[], {"entry": "e", "templates": [], "context_example": {}, "gate": {}}],
)
def test_malformed_bundle_is_rejected(data: object) -> None:
    with pytest.raises((TypeError, KeyError)):
        decode_bundle(data)


def test_malformed_acervo_is_rejected() -> None:
    with pytest.raises(TypeError):
        decode_acervo({})


def test_codec_version_and_fakes_bind_to_the_ports() -> None:
    assert DELIVERABLE_CODEC_VERSION == "d1"
    assert bind_deliverable_ports() == 3
