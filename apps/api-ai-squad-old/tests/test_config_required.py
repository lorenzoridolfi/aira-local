"""
Config de boot obrigatória: fail-loud, agregado e sem ecoar valores.

Os helpers são testados em isolamento (com o registro de erros zerado a cada teste)
porque `config` já foi importado pela suíte — reimportar o módulo com o ambiente
mutilado derrubaria a coleção inteira.
"""

import os
import pathlib
import subprocess
import sys

import pytest

import config


@pytest.fixture(autouse=True)
def _erros_limpos():
    """Cada teste começa com o registro de erros vazio e o devolve limpo — senão um
    teste contamina o `_raise_on_config_errors` do seguinte."""
    anterior = list(config._config_errors)
    config._config_errors.clear()
    yield
    config._config_errors.clear()
    config._config_errors.extend(anterior)


def test_required_ausente_registra_e_nao_levanta_na_hora(monkeypatch):
    """Registrar em vez de levantar é o que permite reportar TUDO de uma vez: falhar na
    primeira faltante transformaria um deploy em N tentativas."""
    monkeypatch.delenv("UMA_ENV_QUE_NAO_EXISTE", raising=False)
    assert config._required("UMA_ENV_QUE_NAO_EXISTE") == ""
    assert len(config._config_errors) == 1


def test_required_trata_string_em_branco_como_ausente(monkeypatch):
    monkeypatch.setenv("ENV_EM_BRANCO", "   ")
    config._required("ENV_EM_BRANCO")
    assert any("ENV_EM_BRANCO" in e for e in config._config_errors)


def test_required_defined_aceita_vazio(monkeypatch):
    """Vazio é valor legítimo em algumas envs (CREW_OLLAMA_REASONING_EFFORT vazio =
    não enviar o campo). Sem esta variante, 'nada default' viraria 'impossível
    expressar o vazio'."""
    monkeypatch.setenv("ENV_VAZIA_OK", "")
    assert config._required_defined("ENV_VAZIA_OK") == ""
    assert config._config_errors == []

    monkeypatch.delenv("ENV_VAZIA_OK", raising=False)
    config._required_defined("ENV_VAZIA_OK")
    assert len(config._config_errors) == 1


def test_erro_agrega_todas_as_faltantes(monkeypatch):
    for nome in ("FALTA_A", "FALTA_B", "FALTA_C"):
        monkeypatch.delenv(nome, raising=False)
        config._required(nome)

    with pytest.raises(config.ConfigError) as exc:
        config._raise_on_config_errors()

    texto = str(exc.value)
    assert "FALTA_A" in texto and "FALTA_B" in texto and "FALTA_C" in texto


def test_erro_nunca_ecoa_o_valor(monkeypatch):
    """Parte destas chaves é credencial. Uma mensagem de config que ecoa o valor vaza
    segredo no log de boot — o mesmo motivo de `require_valid_database_url` validar
    fora do envelope do pydantic."""
    monkeypatch.setenv("UMA_CHAVE_SECRETA", "nao-deve-aparecer-no-log")
    config._required_int("UMA_CHAVE_SECRETA")  # não é inteiro → erro de tipo

    with pytest.raises(config.ConfigError) as exc:
        config._raise_on_config_errors()

    assert "nao-deve-aparecer-no-log" not in str(exc.value)
    assert "UMA_CHAVE_SECRETA" in str(exc.value)


def test_required_one_of_recusa_valor_fora_do_conjunto(monkeypatch):
    monkeypatch.setenv("UM_PROVIDER", "ollamaa")
    config._required_one_of("UM_PROVIDER", config.PROVIDERS)
    assert any("UM_PROVIDER" in e for e in config._config_errors)


def test_required_first_of_aceita_alias(monkeypatch):
    monkeypatch.delenv("PRIMEIRA", raising=False)
    monkeypatch.setenv("SEGUNDA", "valor")
    assert config._required_first_of("PRIMEIRA", "SEGUNDA") == "valor"
    assert config._config_errors == []


def test_required_first_of_falha_quando_nenhuma_existe(monkeypatch):
    monkeypatch.delenv("PRIMEIRA", raising=False)
    monkeypatch.delenv("SEGUNDA", raising=False)
    config._required_first_of("PRIMEIRA", "SEGUNDA")
    assert len(config._config_errors) == 1


def test_bloco_do_provider_so_cobra_o_selecionado():
    """Exigir a credencial da Anthropic quando o operador escolheu Azure tornaria o
    serviço imbootável por falta de algo que ele não usa."""
    exigido = config._provider_requirements("azure", synth=False)
    assert set(exigido) == {
        "AZURE_OPENAI_API_KEY",
        "AZURE_OPENAI_ENDPOINT",
        "AZURE_OPENAI_API_VERSION",
        "CREW_AZURE_OPENAI_MODEL",
    }
    assert config._provider_requirements("stub", synth=False) == {}


@pytest.mark.parametrize(
    "provider, esperado_fases, esperado_sintese",
    [
        ("groq",
         {"CREW_GROQ_API_KEY", "CREW_GROQ_BASE_URL", "CREW_GROQ_MODEL"},
         {"CREW_GROQ_API_KEY", "CREW_GROQ_BASE_URL"}),
        ("openai",
         {"OPENAI_API_KEY", "CREW_OPENAI_MODEL"},
         {"OPENAI_API_KEY"}),
        ("anthropic",
         {"ANTHROPIC_API_KEY", "CREW_ANTHROPIC_MODEL"},
         {"ANTHROPIC_API_KEY"}),
        ("litellm",
         {"LITELLM_BASE_URL", "LITELLM_API_KEY", "CREW_LITELLM_MODEL"},
         {"LITELLM_BASE_URL", "LITELLM_API_KEY"}),
    ],
)
def test_cada_provider_cobra_o_seu_bloco(provider, esperado_fases, esperado_sintese):
    """Os três ramos que NENHUM teste exercitava — medido na T0.1 da onda 2: as linhas
    dos `return` de groq, openai e anthropic estavam descobertas (76,5% da função).

    Por que isso importa mais aqui do que noutro lugar: o modo de falha desta função não
    é teste vermelho. Cobrar a env errada (ou deixar de cobrar) passa no boot e vira
    entregável VAZIO em runtime — foi assim que `CREW_SYNTH_PROVIDER` caiu em
    ollama@localhost no Fargate, com o painel mostrando 16/16.

    A regra que a tabela fixa: `synth=True` NÃO cobra o modelo das fases, porque o
    modelo/deployment da síntese é escolha separada (`CREW_SYNTH_MODEL`, exigido
    incondicionalmente noutro ponto)."""
    assert set(config._provider_requirements(provider, synth=False)) == esperado_fases
    assert set(config._provider_requirements(provider, synth=True)) == esperado_sintese


def test_ollama_troca_a_CHAVE_da_env_conforme_o_papel():
    """⚠️ O ramo `ollama` é o único ASSIMÉTRICO: os outros só somem com o modelo quando
    `synth=True`, mas aqui a própria CHAVE muda — `CREW_OLLAMA_BASE_URL` nas fases,
    `CREW_SYNTH_BASE_URL` na síntese. É exatamente onde uma tabela ingênua erraria."""
    fases = config._provider_requirements("ollama", synth=False)
    sintese = config._provider_requirements("ollama", synth=True)
    assert set(fases) == {"CREW_OLLAMA_BASE_URL", "CREW_OLLAMA_MODEL"}
    assert set(sintese) == {"CREW_SYNTH_BASE_URL"}


def test_provider_desconhecido_nao_cobra_nada():
    """Stub e qualquer nome fora da lista: `{}`. Não é permissividade — quem valida o
    NOME do provider é `_required_one_of`, no boot."""
    assert config._provider_requirements("stub", synth=False) == {}
    assert config._provider_requirements("provider-que-nao-existe", synth=True) == {}


def test_bloco_de_sintese_usa_o_modelo_proprio():
    """O deployment da síntese é escolha separada do das fases: o bloco de síntese não
    cobra CREW_AZURE_OPENAI_MODEL (que é das fases); o modelo dela é CREW_SYNTH_MODEL,
    exigido incondicionalmente."""
    exigido = config._provider_requirements("azure", synth=True)
    assert "CREW_AZURE_OPENAI_MODEL" not in exigido
    assert "AZURE_OPENAI_API_KEY" in exigido


# Snippet do processo filho, na ordem em que importa:
#   1. `import pytest` deixa `config._inject_secret_env` em no-op (mesmo caminho
#      hermético da suíte) — sem isso o boot exigiria o ponteiro do secret e iria à rede.
#   2. O stub de `dotenv` isola o `.env` DO CHECKOUT. `config.py` chama
#      `load_dotenv(_app_root/'.env')` com caminho derivado de `__file__`, então nem
#      `cwd` nem `env` do subprocess o evitam — e esse arquivo tem `AWS_REGION`,
#      `AWS_SECRET_ARN` e `DATABASE_URL` de dev. Sem o stub, cada teste mediria o
#      ambiente da máquina do desenvolvedor por cima do `env` recebido: um teste que
#      remove uma env para ver o boot falhar passaria a ver o boot dar certo, em
#      silêncio. (`dotenv_values`/`find_dotenv` existem no stub porque
#      `pydantic_settings` os importa no import.)
_SNIPPET = (
    "import pytest, sys, types;"
    "d = types.ModuleType('dotenv');"
    "d.load_dotenv = lambda *a, **k: False;"
    "d.dotenv_values = lambda *a, **k: {};"
    "d.find_dotenv = lambda *a, **k: '';"
    "sys.modules['dotenv'] = d;"
    "sys.path.insert(0, 'src');"
    "import config"
)


# Vars do SISTEMA OPERACIONAL que o filho precisa para o interpretador subir — nada de
# config do serviço. `PATH` sempre; `SystemRoot` só existe no Windows, e sem ela o
# `import asyncio` (que `pydantic_settings` faz no import) morre em
# `OSError: [WinError 10106]`: o Winsock não inicializa sem achar o diretório do sistema.
#
# ⚠ Isto NÃO afrouxa a hermeticidade, que é sobre as envs `CREW_*`/AWS: nenhuma delas
# entra por aqui. Antes desta linha, os 14 testes de boot desta família falhavam em
# Windows por artefato de máquina — e um gate que já é vermelho por motivo conhecido
# deixa de reprovar a regressão de verdade que ele existe para pegar.
_ENV_DO_SO = ("PATH", "SystemRoot")


def _boot(env: dict[str, str]) -> subprocess.CompletedProcess:
    """Importa `config` num processo LIMPO, com exatamente `env` — nem o ambiente do
    shell nem o `.env` do checkout entram (ver `_SNIPPET`)."""
    app_root = pathlib.Path(__file__).resolve().parent.parent
    base = {n: os.environ[n] for n in _ENV_DO_SO if n in os.environ}
    return subprocess.run(
        [sys.executable, "-c", _SNIPPET],
        cwd=app_root,
        env={**base, **env},
        capture_output=True,
        text=True,
    )


def _env_azure_completa() -> dict[str, str]:
    return {
        "CREW_API_HOST": "0.0.0.0", "CREW_API_PORT": "5802",
        "CREW_SSE_TICKET_SECRET": "s", "CREW_SSE_TICKET_TTL": "60",
        "REDIS_URL": "redis://localhost:6379",
        "CREW_LLM_PROVIDER": "azure", "CREW_LLM_TEMPERATURE": "0.8",
        "CREW_LLM_MAX_TOKENS": "3500", "CREW_LLM_MAX_RETRIES": "6",
        "CREW_LLM_TIMEOUT": "120", "CREW_MAX_WORKERS": "4",
        "CREW_MAX_CONCURRENT_SESSIONS": "4",
        "CREW_ORCH_SECTION_MAX_CHARS": "2800", "CREW_ORCH_CONTEXT_MAX_CHARS": "12000",
        "CREW_SYNTH_PROVIDER": "azure", "CREW_SYNTH_MODEL": "gpt-5.4",
        "CREW_SYNTH_MAX_TOKENS": "4000", "CREW_SYNTH_TEMPERATURE": "0.2",
        "CREW_SYNTH_TIMEOUT": "300",
        "CREW_SYNTH_PRIOR_SECTION_MAX_CHARS": "5000",
        "CREW_SYNTH_PRIOR_MAX_CHARS": "24000",
        "CREW_SKILL_DIR": "crew_data", "CREW_CORPUS_SOURCE": "db",
        "CREW_DOSSIER_FILE_MAX_CHARS": "2500", "CREW_DOSSIER_MAX_CHARS": "6000",
        # Nenhuma env de coleta de consumo nesta base, e é o ponto: a feature não tem
        # mais chave obrigatória. `CREW_API_APP_INTERNAL_URL` fica de fora de propósito
        # — a ausência dela precisa bootar, e é o que os testes abaixo exercitam.
        "AWS_REGION": "us-east-1", "CREW_DB_SCHEMA": "crew",
        "CREW_DB_POOL_SIZE": "5", "CREW_DB_MAX_OVERFLOW": "10", "CREW_DB_POOL_RECYCLE": "1800", "CREW_DB_ECHO_SQL": "false",
        "AZURE_OPENAI_API_KEY": "k",
        "AZURE_OPENAI_ENDPOINT": "https://exemplo.openai.azure.com/",
        "AZURE_OPENAI_API_VERSION": "2024-10-21",
        "CREW_AZURE_OPENAI_MODEL": "gpt-5.4",
    }


def test_boot_completo_com_azure_sobe():
    """A configuração alvo (Azure nas fases E na síntese) importa sem erro — e sem
    nenhuma env de Ollama, Groq, OpenAI ou Anthropic no ambiente."""
    r = _boot(_env_azure_completa())
    assert r.returncode == 0, r.stderr


def _env_litellm_completa() -> dict[str, str]:
    """Base Azure com fases E síntese trocadas para o gateway, sem nenhuma env Azure."""
    env = {
        k: v for k, v in _env_azure_completa().items()
        if not k.startswith(("AZURE_OPENAI_", "CREW_AZURE_OPENAI_"))
    }
    env.update({
        "CREW_LLM_PROVIDER": "litellm", "CREW_SYNTH_PROVIDER": "litellm",
        "LITELLM_BASE_URL": "https://litellm.exemplo/v1",
        "LITELLM_API_KEY": "sk-litellm",
        "CREW_LITELLM_MODEL": "gpt-5.4",
    })
    return env


def test_boot_completo_com_litellm_sobe():
    """Gateway LiteLLM nas fases e na síntese importa sem erro e sem nenhuma env Azure."""
    r = _boot(_env_litellm_completa())
    assert r.returncode == 0, r.stderr


@pytest.mark.parametrize("chave", ["LITELLM_BASE_URL", "LITELLM_API_KEY", "CREW_LITELLM_MODEL"])
def test_boot_litellm_sem_env_do_bloco_falha(chave):
    env = _env_litellm_completa()
    del env[chave]
    r = _boot(env)
    assert r.returncode != 0
    assert chave in r.stderr


def test_boot_sem_nenhuma_env_lista_todas_as_faltantes():
    """A1/A3: uma falha só, com a lista inteira. Falhar na primeira faltante
    transformaria um deploy em N tentativas."""
    r = _boot({})
    assert r.returncode != 0
    for chave in ("CREW_API_HOST", "CREW_LLM_PROVIDER", "CREW_SYNTH_MODEL", "CREW_DB_SCHEMA"):
        assert chave in r.stderr, f"{chave} não apareceu no erro de boot"


def test_boot_sem_credencial_do_provider_selecionado_falha():
    """R2.5: o bloco cobrado é o do provider ESCOLHIDO."""
    env = _env_azure_completa()
    del env["AZURE_OPENAI_API_KEY"]
    r = _boot(env)
    assert r.returncode != 0
    assert "AZURE_OPENAI_API_KEY" in r.stderr


def test_boot_nao_exige_credencial_de_provider_nao_usado():
    """Exigir a chave da Anthropic num serviço configurado para Azure o tornaria
    imbootável por falta de algo que ele não usa."""
    r = _boot(_env_azure_completa())
    assert r.returncode == 0
    assert "ANTHROPIC" not in r.stderr


def test_boot_com_provider_escrito_errado_falha_em_vez_de_cair_no_ollama():
    """O caso que motivou tudo: um typo no secret criava um provider Ollama válido e a
    sessão inteira rodava contra um host que no Fargate não existe."""
    env = _env_azure_completa()
    env["CREW_LLM_PROVIDER"] = "azuree"
    r = _boot(env)
    assert r.returncode != 0
    assert "CREW_LLM_PROVIDER" in r.stderr


def test_erro_de_boot_nao_ecoa_credencial():
    """A10, pelo caminho real do boot: a chave do Azure não pode aparecer no stderr."""
    env = _env_azure_completa()
    env["AZURE_OPENAI_API_KEY"] = "chave-secreta-nao-deve-vazar"
    del env["CREW_SYNTH_MODEL"]  # força a falha de boot
    r = _boot(env)
    assert r.returncode != 0
    assert "chave-secreta-nao-deve-vazar" not in r.stderr


def test_sintese_ollama_nao_herda_a_base_url_das_fases():
    """A herança `SYNTH_BASE_URL = getenv(..., OLLAMA_BASE_URL)` era o que mandava a
    estruturação do entregável para localhost no Fargate."""
    exigido = config._provider_requirements("ollama", synth=True)
    assert "CREW_SYNTH_BASE_URL" in exigido
    assert "CREW_OLLAMA_BASE_URL" not in exigido


# ── Região da AWS: a única env que o secret não pode entregar sobre si mesmo ────
# Toda a config vive no Secret Manager; a região é a exceção estrutural (é preciso
# conhecê-la para BUSCAR o secret). Em vez de exigi-la da task definition — config do
# serviço fora do secret, divergindo em silêncio —, ela é derivada do ponteiro, que já a
# carrega quando é a ARN completa. Foi a segunda falha de boot da rev 7, atrás da do
# entrypoint: o ambiente do Fargate tem `AWS_DEFAULT_REGION`, e o código exigia o nome
# `AWS_REGION`.

_ARN = "arn:aws:secretsmanager:sa-east-1:546494700342:secret:dev/aira/app-CyRVet"


def test_regiao_vem_da_arn_do_secret_quando_nao_ha_env(monkeypatch):
    monkeypatch.delenv("AWS_REGION", raising=False)
    monkeypatch.delenv("AWS_DEFAULT_REGION", raising=False)
    assert config._resolve_aws_region(_ARN) == "sa-east-1"
    assert not config._config_errors


def test_aws_default_region_serve_de_fonte(monkeypatch):
    """O nome que o próprio SDK da AWS lê — e o que a task definition de dev define."""
    monkeypatch.delenv("AWS_REGION", raising=False)
    monkeypatch.setenv("AWS_DEFAULT_REGION", "us-west-2")
    assert config._resolve_aws_region(_ARN) == "us-west-2"


def test_aws_region_explicita_vence_a_arn(monkeypatch):
    """Override explícito continua no topo (dev local / LocalStack)."""
    monkeypatch.setenv("AWS_REGION", "eu-central-1")
    assert config._resolve_aws_region(_ARN) == "eu-central-1"


def test_nome_amigavel_sem_env_de_regiao_falha_nomeando_a_arn(monkeypatch):
    """Sem ARN completa não há de onde derivar: registra erro em vez de assumir uma
    região (assumir faria o fetch falhar como 'secret não existe', escondendo a causa)."""
    monkeypatch.delenv("AWS_REGION", raising=False)
    monkeypatch.delenv("AWS_DEFAULT_REGION", raising=False)
    assert config._resolve_aws_region("dev/aira/app") == ""
    assert len(config._config_errors) == 1
    erro = config._config_errors[0]
    assert "AWS_REGION" in erro and "arn:aws:secretsmanager" in erro


@pytest.mark.parametrize(
    "ponteiro",
    ["", "dev/aira/app", "arn:aws:s3:::bucket", "arn:aws:secretsmanager:us-east-1"],
)
def test_arn_invalida_nao_inventa_regiao(ponteiro):
    assert config._region_from_secret_arn(ponteiro) == ""


def test_boot_no_ambiente_do_fargate_sem_aws_region():
    """R4.3 — o cenário exato da task definition rev 7: nenhuma `AWS_REGION`, só
    `AWS_DEFAULT_REGION` e o ponteiro do secret. Antes desta mudança o boot morria em
    `AWS_REGION: obrigatória` mesmo com o secret completo."""
    env = _env_azure_completa()
    del env["AWS_REGION"]
    env["AWS_DEFAULT_REGION"] = "us-east-1"
    env["AWS_SECRET_NAME"] = _ARN
    r = _boot(env)
    assert r.returncode == 0, r.stderr


def test_boot_so_com_a_arn_deriva_a_regiao():
    """Nem `AWS_REGION` nem `AWS_DEFAULT_REGION`: a ARN do ponteiro basta."""
    env = _env_azure_completa()
    del env["AWS_REGION"]
    env["AWS_SECRET_ARN"] = _ARN
    r = _boot(env)
    assert r.returncode == 0, r.stderr


def test_boot_sem_regiao_e_sem_arn_completa_falha_nomeado():
    env = _env_azure_completa()
    del env["AWS_REGION"]
    env["AWS_SECRET_NAME"] = "dev/aira/app"
    r = _boot(env)
    assert r.returncode != 0
    assert "AWS_REGION" in r.stderr


# ── Coleta de consumo de LLM: nenhuma env obrigatória ──────────────────────────
# A feature tinha três envs; sobrou UMA, e opcional. A exceção à regra "nada default"
# (`config.py:165`) é deliberada e tem um custo conhecido — um ambiente que não declare
# o destino publica para `localhost` em silêncio —, pago com a linha de boot que loga a
# URL efetiva. O que os testes abaixo protegem é o outro lado: que a ausência de env
# NUNCA volte a significar "não mede".


def test_boot_sem_nenhuma_env_de_coleta_sobe():
    """O caso que a remoção existe para permitir: um ambiente que não sabe desta feature
    boota e mede assim mesmo. Antes, faltar `CREW_LLM_USAGE_ENABLED` era erro de boot."""
    env = _env_azure_completa()
    for chave in (
        "CREW_LLM_USAGE_ENABLED",
        "CREW_LLM_USAGE_STRICT",
        "CREW_API_APP_INTERNAL_URL",
    ):
        env.pop(chave, None)
    r = _boot(env)
    assert r.returncode == 0, r.stderr


def test_sem_a_url_o_destino_cai_no_default_declarado():
    """Sem env, o destino é o default — e é um endereço REAL, não string vazia. Vazia, o
    sink montaria `/internal/llm-usage` sem host e falharia no despachante, longe daqui."""
    assert config.API_APP_INTERNAL_URL == config.DEFAULT_API_APP_INTERNAL_URL
    assert config.DEFAULT_API_APP_INTERNAL_URL.startswith("http")


def test_a_url_declarada_vence_o_default():
    env = _env_azure_completa()
    env["CREW_API_APP_INTERNAL_URL"] = "http://api-app.local:5800"
    r = _boot(env)
    assert r.returncode == 0, r.stderr


@pytest.mark.parametrize(
    "removida", ["CREW_LLM_USAGE_ENABLED", "CREW_LLM_USAGE_STRICT"]
)
def test_as_envs_removidas_nao_voltam_a_desligar_a_coleta(removida):
    """⚠ O teste que guarda a decisão, e o único jeito de ela ser desfeita em silêncio.

    As duas chaves ainda existem em secrets e `.env` de ambientes provisionados antes
    desta mudança. Se alguma voltasse a ser lida, um `false` esquecido num secret
    desligaria a coleta inteira sem ninguém decidir isso — que é exatamente como o
    ledger ficou vazio da primeira vez. Aqui elas são INERTES: presentes, com o valor
    mais perigoso possível, e o boot ignora as duas.
    """
    env = _env_azure_completa()
    env[removida] = "false"
    r = _boot(env)
    assert r.returncode == 0, r.stderr
    assert removida not in r.stderr


def test_a_coleta_nao_tem_mais_chave_de_desligar():
    """Nenhum `LLM_USAGE_ENABLED` sobrou em `config`: um atributo com esse nome só
    poderia existir para alguém consultá-lo antes de medir."""
    assert not hasattr(config, "LLM_USAGE_ENABLED")


def test_o_strict_e_constante_e_falso_em_producao():
    """`STRICT` deixou de ser env para não poder ser ligado em produção por engano — lá,
    derrubar uma geração concluída para reclamar de telemetria é o pior dos dois erros.
    A suíte o liga por `monkeypatch` na fixture `usage_strict`."""
    assert config.LLM_USAGE_STRICT is False


def test_a_url_do_api_app_e_lida_sem_o_path_interno():
    """O sink acrescenta `/internal/llm-usage`; a env carrega só a BASE. Guardar o path
    aqui produziria `/internal/llm-usage/internal/llm-usage` — 404 que só apareceria no
    log do despachante."""
    assert not config.API_APP_INTERNAL_URL.endswith("/internal/llm-usage")
