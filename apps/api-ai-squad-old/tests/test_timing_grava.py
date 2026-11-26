"""`timing.record` precisa GRAVAR — e este teste existe porque ele não gravava.

⚠️ DEFEITO REAL, e do tipo mais caro de achar: silencioso dos dois lados. `record()`
abria `data/timing.jsonl` em modo append sem criar o diretório, e ninguém cria `data/`
— nem o `Dockerfile` (que só faz `WORKDIR /app`), nem o boot, e a pasta não é
versionada. Toda chamada levantava `FileNotFoundError` e caía no `except` do fail-soft,
em nível DEBUG.

O fail-soft existe para a medição nunca derrubar uma sessão. O efeito colateral é que
ele também escondia a ausência COMPLETA de medição: nenhum erro, nenhum aviso, e o
`data/timing.jsonl` que o `design.md` da feature descreve simplesmente nunca nascia.

A suíte não pegava porque os testes de `medindo()` trocam `timing.record` inteiro por um
mock — exercitam quem CHAMA, nunca quem ESCREVE. Por isso este arquivo testa a escrita
real, com `_PATH` apontando para um tmp.

Ver `docs/avaliacoes-externas/` para o que depende desta medição funcionar.
"""

import json
import os

from v2.engine import timing


def test_record_cria_o_diretorio_e_grava(tmp_path, monkeypatch):
    """O caso do defeito: diretório INEXISTENTE, que era onde o `open` falhava."""
    alvo = tmp_path / "data" / "timing.jsonl"
    assert not alvo.parent.exists(), "o teste só vale com o diretório ausente"

    monkeypatch.setattr(timing, "_PATH", str(alvo))
    timing.record(kind="spawn", session="s1", duration_ms=42)

    assert alvo.exists(), "record() não gravou — o diretório não foi criado"
    linha = json.loads(alvo.read_text(encoding="utf-8").strip())
    assert linha["kind"] == "spawn"
    assert linha["session"] == "s1"
    assert linha["duration_ms"] == 42
    assert "ts" in linha, "todo evento carimba o instante"


def test_record_acumula_sem_truncar(tmp_path, monkeypatch):
    """Modo append: a segunda chamada não pode apagar a primeira."""
    alvo = tmp_path / "data" / "timing.jsonl"
    monkeypatch.setattr(timing, "_PATH", str(alvo))

    timing.record(kind="spawn", session="s1")
    timing.record(kind="usage", session="s1")

    linhas = [json.loads(x) for x in alvo.read_text(encoding="utf-8").splitlines() if x]
    assert [x["kind"] for x in linhas] == ["spawn", "usage"]


def test_record_segue_fail_soft_quando_o_caminho_e_impossivel(tmp_path, monkeypatch):
    """O conserto NÃO pode custar o fail-soft: medição quebrada não derruba sessão.

    Um arquivo comum no lugar do diretório faz o `makedirs` levantar `NotADirectoryError`
    (ou `FileExistsError`). O contrato é que `record()` engula e siga.
    """
    bloqueio = tmp_path / "data"
    bloqueio.write_text("sou um arquivo, não um diretório", encoding="utf-8")

    monkeypatch.setattr(timing, "_PATH", str(bloqueio / "timing.jsonl"))
    timing.record(kind="spawn", session="s1")  # não levanta

    assert bloqueio.is_file(), "o arquivo que bloqueia segue intacto"


def test_a_suite_nao_escreve_no_coletor_de_producao():
    """Guarda da fixture de sessão do `conftest`: `_PATH` foi desviado para tmp.

    Sem isto, o `makedirs` acima transformaria cada passada da suíte em escrita no
    `data/timing.jsonl` real — que é o buraco medido na origem (472.177 linhas, ~1%
    reais).
    """
    raiz_do_app = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    producao = os.path.join(raiz_do_app, "data", "timing.jsonl")

    assert os.path.abspath(timing._PATH) != os.path.abspath(producao), (
        "a fixture _telemetria_nao_vaza_para_producao não está ativa"
    )
