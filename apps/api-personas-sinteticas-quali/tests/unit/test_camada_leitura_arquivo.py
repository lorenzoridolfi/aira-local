"""Caminhos de FALHA da leitura de arquivo em `camada_psicografica`.

Estes testes existem por causa do `python:S5754`: os dois blocos abaixo tinham
`except:` nu, que engolia qualquer coisa — inclusive `KeyboardInterrupt` e
`SystemExit`. Estreitar para classes nomeadas só é seguro com prova de que o
fallback continua acontecendo nos casos que de fato ocorrem em operação:

  - o arquivo não existe (deploy sem o JSON de perguntas);
  - o arquivo existe mas não é JSON válido (truncado, meio-gravado);
  - o arquivo existe mas não é UTF-8 (a leitura decodifica antes de parsear, então
    `UnicodeDecodeError` escapa do `except json.JSONDecodeError` interno).

Sem estes casos, o estreitamento passaria a propagar exceção onde antes havia
fallback, e nada na suíte perceberia.
"""

from types import SimpleNamespace

import pytest

from personas_sinteticas_quali.application.geracao import camada_psicografica as cp
from personas_sinteticas_quali.application.geracao.camada_psicografica import (
    CamadaPsicografica,
    _detectar_tipo_arquivo,
)


# --- _detectar_tipo_arquivo --------------------------------------------------

def test_detectar_tipo_arquivo_inexistente(tmp_path):
    """Arquivo ausente → OSError → fallback 'pesquisa', sem propagar."""
    assert _detectar_tipo_arquivo(str(tmp_path / "nao-existe.json")) == "pesquisa"


def test_detectar_tipo_arquivo_diretorio(tmp_path):
    """Caminho é um diretório → IsADirectoryError (OSError) → fallback."""
    assert _detectar_tipo_arquivo(str(tmp_path)) == "pesquisa"


def test_detectar_tipo_arquivo_nao_utf8(tmp_path):
    """Bytes fora de UTF-8 → UnicodeDecodeError → fallback.

    Escapa do `except json.JSONDecodeError` interno porque o decode acontece na
    leitura, antes do parse — é o caso que justifica nomear UnicodeDecodeError.
    """
    alvo = tmp_path / "latin1.json"
    alvo.write_bytes(b'{"tema": "informa\xe7\xe3o"}')
    assert _detectar_tipo_arquivo(str(alvo)) == "pesquisa"


def test_detectar_tipo_arquivo_json_invalido(tmp_path):
    """JSON truncado → JSONDecodeError (except interno) → 'pesquisa'."""
    alvo = tmp_path / "truncado.json"
    alvo.write_text('{"perguntas": [', encoding="utf-8")
    assert _detectar_tipo_arquivo(str(alvo)) == "pesquisa"


def test_detectar_tipo_arquivo_questionario_valido(tmp_path):
    """Caminho FELIZ: prova que o estreitamento não passou a engolir o sucesso."""
    alvo = tmp_path / "q.json"
    alvo.write_text('{"perguntas": [{"id": "p1"}]}', encoding="utf-8")
    assert _detectar_tipo_arquivo(str(alvo)) == "questionario"


def test_detectar_tipo_arquivo_nao_interrompe_por_keyboard_interrupt(tmp_path, monkeypatch):
    """`KeyboardInterrupt` PROPAGA — era o que o `except:` nu engolia.

    Este é o comportamento que a correção do S5754 comprou; sem este teste, um
    `except Exception` frouxo passaria despercebido.
    """
    alvo = tmp_path / "q.json"
    alvo.write_text("{}", encoding="utf-8")

    def _boom(*a, **k):
        raise KeyboardInterrupt

    monkeypatch.setattr(cp.json, "load", _boom)
    with pytest.raises(KeyboardInterrupt):
        _detectar_tipo_arquivo(str(alvo))


# --- CamadaPsicografica._filtrar_por_categoria -------------------------------

@pytest.fixture
def camada():
    """Dublê mínimo do LLMClient: `_filtrar_por_categoria` não chama o LLM, mas o
    construtor lê `llm.model`."""
    return CamadaPsicografica(llm=SimpleNamespace(model="dummy"))


def test_filtrar_por_categoria_sem_arquivo_de_perguntas(camada, monkeypatch, tmp_path):
    """PERGUNTAS_PATH aponta para arquivo ausente → segue sem enriquecer."""
    monkeypatch.setattr(cp, "PERGUNTAS_PATH", str(tmp_path / "ausente.json"))
    questionario = {"perguntas": [{"categoria": "Demografia", "pergunta": "Idade?"}]}
    assert camada._filtrar_por_categoria(questionario, "Demografia") != []


def test_filtrar_por_categoria_arquivo_corrompido(camada, monkeypatch, tmp_path):
    """PERGUNTAS_PATH existe mas está truncado → fallback silencioso, sem crash."""
    ruim = tmp_path / "perguntas.json"
    ruim.write_text('[{"id": "p1"', encoding="utf-8")
    monkeypatch.setattr(cp, "PERGUNTAS_PATH", str(ruim))
    questionario = {"perguntas": [{"categoria": "Demografia", "pergunta": "Idade?"}]}
    assert camada._filtrar_por_categoria(questionario, "Demografia") != []


def test_filtrar_por_categoria_arquivo_nao_utf8(camada, monkeypatch, tmp_path):
    """PERGUNTAS_PATH fora de UTF-8 → UnicodeDecodeError → fallback."""
    ruim = tmp_path / "perguntas.json"
    ruim.write_bytes(b'[{"id": "p1", "texto": "idade\xe7"}]')
    monkeypatch.setattr(cp, "PERGUNTAS_PATH", str(ruim))
    questionario = {"perguntas": [{"categoria": "Demografia", "pergunta": "Idade?"}]}
    assert camada._filtrar_por_categoria(questionario, "Demografia") != []
