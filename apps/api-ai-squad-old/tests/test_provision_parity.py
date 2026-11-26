"""
Paridade entre o que o serviço EXIGE e o que o bootstrap SEMEIA.

O serviço não tem defaults: uma env obrigatória que ninguém semeia não degrada, derruba
o boot. E o bootstrap (`scripts/dev/provision-aws.mjs`) vive em outro diretório do
monorepo, então nada além deste teste liga as duas pontas — adicionar um `_required(...)`
no `config.py` e esquecer o `provision-aws.mjs` quebraria o ambiente local inteiro, e só
no próximo `pnpm bootstrap`.

Escopo: só as chaves `CREW_*` incondicionais. As condicionais ao provider
(`CREW_OLLAMA_*`, credenciais Azure/Groq/OpenAI/Anthropic) dependem de qual provider está
selecionado e são cobradas em `test_config_required.py`.
"""

from __future__ import annotations

import pathlib
import re

import pytest

_PROVISION = (
    pathlib.Path(__file__).resolve().parents[3] / "scripts" / "dev" / "provision-aws.mjs"
)
_CONFIG = pathlib.Path(__file__).resolve().parents[1] / "src" / "config.py"

# Exigidas condicionalmente (só quando o bloco correspondente está selecionado), logo
# fora da paridade incondicional — e fora dos DOIS sentidos: nem cobradas como faltantes,
# nem acusadas de chave morta quando semeadas "a mais".
# `CREW_AZURE_OPENAI_MODEL` é semeada porque o ambiente usa Azure; `CREW_OLLAMA_*` não é
# semeada porque o ambiente não usa Ollama.
_CONDICIONAIS = {
    "CREW_OLLAMA_BASE_URL",
    "CREW_OLLAMA_MODEL",
    "CREW_OLLAMA_REASONING_EFFORT",
    "CREW_SYNTH_BASE_URL",
    "CREW_AZURE_OPENAI_MODEL",
    "CREW_GROQ_API_KEY",
    "CREW_GROQ_BASE_URL",
    "CREW_GROQ_MODEL",
    "CREW_OPENAI_MODEL",
    "CREW_ANTHROPIC_MODEL",
    "CREW_LITELLM_MODEL",
    # A única condicional fora dos blocos de provider, e a única env que sobrou da
    # coleta de consumo: OPCIONAL no motor (`_raw` + default), e por isso fora da
    # paridade nos dois sentidos. Segue semeada porque em AWS o api-app não está em
    # `localhost` — sem ela o motor mede e publica para o default local.
    "CREW_API_APP_INTERNAL_URL",
}


def _exigidas() -> set[str]:
    """Chaves CREW_* pedidas por um `_required*(...)` de nível de módulo."""
    fonte = _CONFIG.read_text(encoding="utf-8")
    return set(re.findall(r'_required\w*\(\s*"(CREW_[A-Z0-9_]+)"', fonte)) - _CONDICIONAIS


def _semeadas() -> set[str]:
    """Chaves CREW_* que `crewEngineSecrets()` põe no payload do secret."""
    fonte = _PROVISION.read_text(encoding="utf-8")
    corpo = re.search(
        r"function crewEngineSecrets\([^)]*\)\s*\{(.*?)\n\}", fonte, re.DOTALL
    )
    assert corpo, "crewEngineSecrets() não encontrada em provision-aws.mjs"
    return set(re.findall(r"^\s+(CREW_[A-Z0-9_]+):", corpo.group(1), re.MULTILINE)) - _CONDICIONAIS


@pytest.mark.skipif(
    not _PROVISION.exists(), reason="provision-aws.mjs fora do checkout (app isolado)"
)
def test_bootstrap_semeia_tudo_que_o_servico_exige():
    faltando = _exigidas() - _semeadas()
    assert not faltando, (
        "estas envs são obrigatórias no config.py e o provision-aws.mjs não as semeia — "
        f"o boot local quebraria: {sorted(faltando)}"
    )


@pytest.mark.skipif(
    not _PROVISION.exists(), reason="provision-aws.mjs fora do checkout (app isolado)"
)
def test_bootstrap_nao_semeia_chave_morta():
    """O caminho oposto: chave que o serviço deixou de exigir e continua no secret vira
    config fantasma — alguém a lê como verdade e ela não governa nada."""
    sobrando = _semeadas() - _exigidas()
    assert not sobrando, (
        "estas envs são semeadas no secret e o config.py não as usa mais: "
        f"{sorted(sobrando)}"
    )
