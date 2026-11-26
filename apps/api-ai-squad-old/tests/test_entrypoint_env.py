"""
O entrypoint do container não pode ler env — e é um teste que garante isso.

Regressão de um bug de deploy real (2026-07-25, task definition rev 7, exit 2):

    /app/entrypoint.sh: 27: CREW_API_HOST: parameter not set

`CREW_API_HOST=0.0.0.0` e `CREW_API_PORT=5802` estavam no secret `dev/aira/app` todo o
tempo. O problema era ORDEM DE LEITURA: o secret é lido por `import config`, dentro do
Python, e o `entrypoint.sh` expandia `${CREW_API_HOST}` no shell — antes de o Python
existir. Com `set -eu`, a expansão de uma env indefinida aborta o container.

Nada no repositório impedia essa forma de escrever o entrypoint; a suíte roda a
aplicação por `import`, nunca pelo script. Daí este teste ler o arquivo como texto:
é o único ponto onde o contrato "o container recebe de fora apenas o PONTEIRO do
secret" pode ser verificado sem subir um container.
"""

from __future__ import annotations

import pathlib
import re

_APP_ROOT = pathlib.Path(__file__).resolve().parents[1]
_ENTRYPOINT = _APP_ROOT / "entrypoint.sh"
_DOCKERFILE = _APP_ROOT / "Dockerfile"


def _linhas_de_comando() -> list[str]:
    """Linhas executáveis do entrypoint (sem comentários nem linhas vazias)."""
    return [
        linha
        for linha in _ENTRYPOINT.read_text(encoding="utf-8").splitlines()
        if linha.strip() and not linha.lstrip().startswith("#")
    ]


def test_entrypoint_nao_expande_env():
    """O caso exato do exit 2: qualquer `${...}` numa linha de comando volta a exigir
    que a env exista no shell, isto é, fora do secret."""
    with_expansao = [linha for linha in _linhas_de_comando() if re.search(r"\$\{?\w", linha)]
    assert not with_expansao, (
        "o entrypoint voltou a expandir env no shell — o secret só é lido dentro do "
        f"Python, então isto aborta o container com 'parameter not set': {with_expansao}"
    )


def test_entrypoint_sobe_o_servidor_pelo_python():
    """O runner é `src/main.py` (bloco `__main__`), que já tem `config` importado e
    portanto o secret carregado."""
    comandos = _linhas_de_comando()
    assert any(
        linha.startswith("exec python ") and linha.rstrip().endswith("src/main.py")
        for linha in comandos
    ), f"esperado `exec python .../src/main.py` como último comando; veio: {comandos}"


def test_entrypoint_mantem_set_eu():
    """`-e` continua abortando se o exec falhar — o fail-loud de config migrou para o
    `config.py`, mas o do script não deve simplesmente desaparecer."""
    assert "set -eu" in _linhas_de_comando()[0]


def test_dockerfile_continua_apontando_o_entrypoint():
    """Se o ENTRYPOINT deixasse de ser o script, os testes acima passariam a medir um
    arquivo que ninguém executa."""
    assert 'ENTRYPOINT ["/app/entrypoint.sh"]' in _DOCKERFILE.read_text(encoding="utf-8")


def test_runner_preserva_as_opcoes_de_proxy():
    """A CLI passava `--proxy-headers --forwarded-allow-ips='*'`; atrás do ALB + gateway,
    perder isso quebra esquema/host nos redirects. Verificado no fonte porque chamar
    `uvicorn.run` num teste subiria um servidor."""
    fonte = (_APP_ROOT / "src" / "main.py").read_text(encoding="utf-8")
    bloco = fonte.split('if __name__ == "__main__":', 1)
    assert len(bloco) == 2, "o bloco __main__ de src/main.py desapareceu"
    runner = bloco[1]
    assert "proxy_headers=True" in runner
    assert 'forwarded_allow_ips="*"' in runner
    assert "config.CREW_API_HOST" in runner and "config.CREW_API_PORT" in runner
