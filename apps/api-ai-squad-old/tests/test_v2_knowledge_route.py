"""`GET /squad/v2/knowledge/{dossie}/{arquivo}` — R-12 de `.specs/features/readout-do-febraban/`.

A rota existe para o chip de procedência do entregável ter destino. O que precisa
ficar travado aqui são duas coisas de natureza diferente:

1. O contrato de leitura: título vindo do `# Título` do arquivo (e não do nome
   dele), markdown inteiro, `ref` já montado para o front casar com a entrada de
   `deliverable_data.fontes`.
2. A travessia de caminho. Os dois segmentos vêm da URL e viram caminho em disco;
   a guarda mora em `read_slice_for_reader`, e o teste dela vive aqui porque é
   pela ROTA que um `..` chegaria.

⚠ Sem lifespan e sem Postgres: a rota lê arquivo do disco e não toca o banco.
"""

from __future__ import annotations

import os

import pytest
from fastapi.testclient import TestClient

from v2 import config as v2config

# A slice real do corpus do setor financeiro usada como caso feliz. Escolhida por
# ser estável (entrou com o corpus, em `squad-corpus-setor-financeiro`) e por ter
# `# Título` de verdade no corpo.
DOSSIE = "setor-financeiro"
ARQUIVO = "bnpl-pix-parcelado.md"


@pytest.fixture
def client():
    """`TestClient` sem lifespan — esta rota não precisa de banco."""
    import main

    return TestClient(main.app)


def _caminho_da_slice() -> str:
    return os.path.join(
        v2config.CREW_SKILL_DIR, "library", "knowledge", "dossiers", DOSSIE, ARQUIVO
    )


# ── Caso feliz ───────────────────────────────────────────────────────────────


def test_200_devolve_titulo_e_markdown_da_slice(client):
    r = client.get(f"/squad/v2/knowledge/{DOSSIE}/{ARQUIVO}")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ref"] == f"{DOSSIE}/{ARQUIVO}"
    assert body["dossie"] == DOSSIE
    assert body["arquivo"] == ARQUIVO
    assert body["markdown"].strip()


def test_o_titulo_vem_do_corpo_do_arquivo_nao_do_nome(client):
    """`bnpl-pix-parcelado.md` derivado do filename daria "Bnpl pix parcelado".
    O título está escrito no arquivo, por quem o redigiu."""
    with open(_caminho_da_slice(), encoding="utf-8") as f:
        primeira_h1 = next(
            linha[2:].strip() for linha in f if linha.startswith("# ")
        )

    body = client.get(f"/squad/v2/knowledge/{DOSSIE}/{ARQUIVO}").json()
    assert body["titulo"] == primeira_h1


def test_markdown_vem_inteiro_sem_o_cap_de_prompt(client):
    """Quem clicou no chip quer o documento, não a fatia que coube na janela do
    modelo. O corpo servido não pode trazer a marca de corte de `_cap`."""
    body = client.get(f"/squad/v2/knowledge/{DOSSIE}/{ARQUIVO}").json()
    assert not body["markdown"].rstrip().endswith("[…]")


# ── Ausência ─────────────────────────────────────────────────────────────────


def test_404_em_slice_inexistente(client):
    r = client.get(f"/squad/v2/knowledge/{DOSSIE}/nao-existe.md")
    assert r.status_code == 404
    assert "nao-existe.md" in r.json()["detail"]


def test_404_em_dossie_inexistente(client):
    r = client.get(f"/squad/v2/knowledge/dossie-que-nao-existe/{ARQUIVO}")
    assert r.status_code == 404


# ── Travessia de caminho ─────────────────────────────────────────────────────


@pytest.mark.parametrize(
    "dossie,arquivo",
    [
        ("..", ARQUIVO),
        (".", ARQUIVO),
        (".hidden", ARQUIVO),
        (DOSSIE, ".."),
        (DOSSIE, "..%2Fconfig.py"),
        (DOSSIE, ".env"),
        ("", ARQUIVO),
    ],
)
def test_segmento_fora_da_forma_permitida_sai_404(client, dossie, arquivo):
    """Recusa por forma, e sempre 404 — nunca 400. Distinguir "não pode" de "não
    existe" entregaria de graça a informação de que o caminho existe."""
    r = client.get(f"/squad/v2/knowledge/{dossie}/{arquivo}")
    assert r.status_code == 404, f"{dossie}/{arquivo} respondeu {r.status_code}"


def test_o_arquivo_lido_fica_mesmo_dentro_da_pasta_de_dossies(client):
    """Guarda de fim a fim: um segmento com barra codificada não pode alcançar
    nada acima de `library/knowledge/dossiers/`.

    O `..%2F..%2F` chega decodificado ao path param — é exatamente o caso que a
    lista de permissão de forma barra por conter `/`."""
    r = client.get(f"/squad/v2/knowledge/{DOSSIE}/..%2F..%2F..%2Fconfig.py")
    assert r.status_code == 404
    assert "config.py" not in r.text or r.json()["detail"].startswith("slice")
