"""`CREW_CORPUS_SOURCE`: a origem do corpus é escolha declarada, nunca assumida.

Spec `crew-corpus-fonte-configuravel`, CSRC-06/CSRC-07. A env decide se o motor lê o
corpus das tabelas `crew_*` ou de `crew_data/` + `crew_data/squads/`. Como toda env deste
serviço, ela é obrigatória e sem default (spec `api-ai-squad-sem-defaults`): o modo em que
o serviço roda é a última coisa que pode ser adivinhada — foi um default de provider caindo
em `ollama@localhost` que produziu entregável vazio em dev, com o sintoma aparecendo 11
minutos depois do boot.

O boot é exercitado em processo LIMPO (`_boot` de `test_config_required`, com o stub de
`dotenv` que isola o `.env` do checkout): reimportar `config` dentro da suíte com o
ambiente mutilado derrubaria a coleção inteira.
"""

import os

import pytest
from test_config_required import _boot, _env_azure_completa

import config


@pytest.fixture(autouse=True)
def _erros_limpos():
    """Mesma disciplina de `test_config_required`: o registro de erros de config é global,
    então cada teste começa e termina com ele no estado em que estava."""
    anterior = list(config._config_errors)
    config._config_errors.clear()
    yield
    config._config_errors.clear()
    config._config_errors.extend(anterior)


# ── Boot: a env é obrigatória e restrita ────────────────────────────────────


def test_boot_sem_corpus_source_falha_citando_a_chave():
    """Ausente = o serviço NÃO sobe. Sem isto, a feature inteira teria um default
    implícito ('db') escondido no código, que é o que esta spec recusa."""
    env = _env_azure_completa()
    env.pop("CREW_CORPUS_SOURCE", None)
    r = _boot(env)
    assert r.returncode != 0
    assert "CREW_CORPUS_SOURCE" in r.stderr


def test_boot_com_valor_invalido_lista_os_valores_aceitos():
    """Um valor escrito errado ('banco', 'file', 'DB ') não pode cair no modo banco em
    silêncio — o operador precisa ver o conjunto aceito na própria mensagem."""
    env = _env_azure_completa()
    env["CREW_CORPUS_SOURCE"] = "banco"
    r = _boot(env)
    assert r.returncode != 0
    assert "CREW_CORPUS_SOURCE" in r.stderr
    assert "db" in r.stderr and "files" in r.stderr


@pytest.mark.parametrize("origem", ["db", "files"])
def test_boot_sobe_nos_dois_modos_com_o_corpus_no_lugar(origem):
    """Controle positivo: com as pastas do corpus presentes (é o caso do checkout), os
    dois modos bootam."""
    env = _env_azure_completa()
    env["CREW_CORPUS_SOURCE"] = origem
    r = _boot(env)
    assert r.returncode == 0, r.stderr


# ── Boot: no modo `files`, as pastas são pré-requisito ──────────────────────


def test_boot_files_com_skill_dir_inexistente_falha_no_boot():
    """CSRC-07: a pasta ausente tem de derrubar o BOOT, não a primeira sessão. Descobrir
    isso na primeira sessão significa descobrir depois de o cliente já ter esperado."""
    env = _env_azure_completa()
    env["CREW_CORPUS_SOURCE"] = "files"
    env["CREW_SKILL_DIR"] = "pasta-que-nao-existe"
    r = _boot(env)
    assert r.returncode != 0
    assert "CREW_SKILL_DIR" in r.stderr


def test_boot_db_nao_exige_as_pastas_do_corpus():
    """Controle NEGATIVO — o que separa "validação da origem ativa" de "validação
    genérica": no modo banco as pastas são irrelevantes, e exigi-las tornaria o serviço
    imbootável por falta de algo que ele não lê."""
    env = _env_azure_completa()
    env["CREW_CORPUS_SOURCE"] = "db"
    env["CREW_SKILL_DIR"] = "pasta-que-nao-existe"
    r = _boot(env)
    assert r.returncode == 0, r.stderr


# ── O helper da checagem de pasta, em isolamento ────────────────────────────


def test_require_corpus_dir_registra_rotulo_e_caminho():
    """A mensagem cita o CAMINHO RESOLVIDO, e não só o nome da chave.

    É uma exceção consciente à regra "só nomes de chave" que vale para as demais envs:
    aquela regra existe porque parte delas é credencial, e um caminho de pasta não é. Sem
    o caminho, um `CREW_SKILL_DIR` relativo errado vira caça ao tesouro — o valor da env e
    o diretório em que ele resolve não são a mesma string.
    """
    config._require_corpus_dir("CREW_SKILL_DIR", "/caminho/que/nao/existe")
    assert len(config._config_errors) == 1
    erro = config._config_errors[0]
    assert "CREW_SKILL_DIR" in erro
    assert "/caminho/que/nao/existe" in erro


def test_require_corpus_dir_aceita_pasta_existente():
    config._require_corpus_dir("SQUADS_DIR", config.SQUADS_DIR)
    assert config._config_errors == []


def test_squads_dir_tambem_e_cobrado_no_modo_files():
    """Os manifestos de time vivem FORA do `crew_data/` (em `crew_data/squads/`), e sem eles o
    modo arquivo não monta um time sequer. `SQUADS_DIR` é derivado, não configurável por
    env — por isso a cobertura é do helper, com o caminho forjado."""
    config._require_corpus_dir("SQUADS_DIR", os.path.join(config.SQUADS_DIR, "inexistente"))
    assert any("SQUADS_DIR" in e for e in config._config_errors)


# ── A constante exposta ─────────────────────────────────────────────────────


def test_corpus_source_e_um_dos_dois_valores():
    """A suíte roda em modo `db` (conftest._TEST_ENV). Se este teste falhar, alguém trocou
    o valor da suíte — e os testes do motor passaram a medir outra origem."""
    assert config.CORPUS_SOURCE in ("db", "files")
