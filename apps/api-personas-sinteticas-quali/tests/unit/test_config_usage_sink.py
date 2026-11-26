"""Unit da resolução do destino do ledger de consumo (`api_app_internal_url`).

Regressão de um defeito medido: o campo tinha default `http://localhost:3001` e a
chave não existia em secret, task ECS nem CDK. Em Fargate cada serviço é uma task
própria, então o default publicava dentro do PRÓPRIO container — e como a
publicação é fail-open, o evento sumia sem sintoma. O ledger ficou de 04 a 14/09/2026
sem receber nada enquanto 16 personas eram geradas.
"""

import pytest
from pydantic import ValidationError

from personas_sinteticas_quali import config
from personas_sinteticas_quali.config import Settings

_PG_URL = "postgresql://u:p@h:5432/db"
_ENV_KEYS = [
    "AWS_SECRET_ARN", "AWS_SECRET_NAME", "AWS_REGION", "AWS_ENDPOINT_URL",
    "DATABASE_URL", "API_APP_URL", "API_APP_INTERNAL_URL",
]


@pytest.fixture(autouse=True)
def clean_env(monkeypatch):
    for k in _ENV_KEYS:
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setenv("DATABASE_URL", _PG_URL)


def test_precedencia_api_app_url(monkeypatch):
    """`API_APP_URL` sozinha resolve — é a chave que a plataforma já popula."""
    monkeypatch.setenv("API_APP_URL", "http://api-app.interno:3001")
    assert Settings(_env_file=None).api_app_internal_url == "http://api-app.interno:3001"


def test_override_explicito_vence(monkeypatch):
    """`API_APP_INTERNAL_URL` existe para o dia em que a rota interna divergir."""
    monkeypatch.setenv("API_APP_URL", "http://api-app.interno:3001")
    monkeypatch.setenv("API_APP_INTERNAL_URL", "http://api-app.privado:9999")
    assert Settings(_env_file=None).api_app_internal_url == "http://api-app.privado:9999"


def test_sem_chave_nenhuma_falha_no_boot():
    """Sem nenhuma das duas, levanta NO BOOT nomeando as duas.

    Falhar aqui é o ponto: com a publicação fail-open, uma URL ausente não produz
    sintoma nenhum no caminho do usuário — só um log dentro de um container.
    """
    with pytest.raises(ValidationError) as exc:
        Settings(_env_file=None)
    msg = str(exc.value)
    assert "API_APP_URL" in msg
    assert "API_APP_INTERNAL_URL" in msg


def test_resolve_pelo_secret_com_chave_minuscula(monkeypatch):
    """O caminho REAL de runtime: tudo vem do Secret Manager.

    `_AwsSecretSource` entrega as chaves do secret já em minúsculas. Um
    `validation_alias` só com as variantes UPPERCASE casaria o env e NÃO casaria o
    secret — ou seja, passaria nos outros testes deste arquivo e falharia o boot em
    produção, exatamente onde não dá para ver.
    """
    monkeypatch.setenv("AWS_SECRET_ARN", "arn:fake")
    monkeypatch.setattr(
        config,
        "_load_aws_secret",
        lambda name, region, endpoint_url="": {
            "DATABASE_URL": _PG_URL,
            "API_APP_URL": "http://api-app.ecs.interno:3001",
        },
    )
    assert Settings(_env_file=None).api_app_internal_url == "http://api-app.ecs.interno:3001"


def test_secret_sem_a_chave_falha_no_boot(monkeypatch):
    monkeypatch.setenv("AWS_SECRET_ARN", "arn:fake")
    monkeypatch.setattr(
        config,
        "_load_aws_secret",
        lambda name, region, endpoint_url="": {"DATABASE_URL": _PG_URL},
    )
    with pytest.raises(ValidationError):
        Settings(_env_file=None)


def test_espaco_em_branco_nao_conta_como_configurado(monkeypatch):
    """Uma chave presente e vazia é ausência, não configuração."""
    monkeypatch.setenv("API_APP_URL", "   ")
    with pytest.raises(ValidationError):
        Settings(_env_file=None)
