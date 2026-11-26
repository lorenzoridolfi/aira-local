"""Async engine configuration: driver, TLS and RDS-friendly pool settings."""

import datetime
import logging
import ssl
from pathlib import Path

import pytest
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

from app.shared.infrastructure.db.engine import (
    DatabaseConfig,
    DatabaseConfigError,
    build_connect_args,
    create_engine,
    create_session_factory,
    to_async_url,
)


@pytest.mark.parametrize(
    "raw",
    [
        "postgresql://u:p@db:5432/airadb",
        "postgresql+psycopg://u:p@db:5432/airadb",
        "postgresql+asyncpg://u:p@db:5432/airadb",
    ],
)
def test_to_async_url_forces_asyncpg(raw: str) -> None:
    url, ssl_mode = to_async_url(raw)

    assert url.drivername == "postgresql+asyncpg"
    assert url.database == "airadb"
    assert ssl_mode is None


def test_to_async_url_moves_sslmode_out_of_the_query() -> None:
    url, ssl_mode = to_async_url("postgresql://u:p@db/airadb?sslmode=require&application_name=x")

    assert ssl_mode == "require"
    assert "sslmode" not in url.query
    assert url.query["application_name"] == "x"


def test_to_async_url_rejects_other_databases_and_unknown_ssl_modes() -> None:
    with pytest.raises(DatabaseConfigError):
        to_async_url("mysql://u:p@db/airadb")
    with pytest.raises(DatabaseConfigError):
        to_async_url("postgresql://u:p@db/airadb?sslmode=bogus")
    with pytest.raises(DatabaseConfigError):
        to_async_url("not a url")


def test_connect_args_without_tls() -> None:
    assert build_connect_args(None, None) == {}
    assert build_connect_args("require", None) == {"ssl": "require"}


def test_connect_args_with_ca_bundle_verifies_the_server(tmp_path: Path) -> None:
    bundle = tmp_path / "rds-ca.pem"
    bundle.write_text(_self_signed_pem())

    args = build_connect_args("verify-full", str(bundle))

    context = args["ssl"]
    assert isinstance(context, ssl.SSLContext)
    assert context.verify_mode is ssl.CERT_REQUIRED
    assert context.check_hostname is True


def test_engine_uses_configured_pool_and_never_leaks_the_url() -> None:
    config = DatabaseConfig(
        url="postgresql://user:s3cret@db:5432/airadb", pool_size=7, max_overflow=2
    )

    engine = create_engine(config)
    factory = create_session_factory(engine)

    assert engine.dialect.driver == "asyncpg"
    assert engine.pool.size() == 7  # type: ignore[attr-defined]
    assert factory.kw["expire_on_commit"] is False
    assert "s3cret" not in repr(config)


def test_engine_logs_which_database_it_uses_without_the_password(
    caplog: pytest.LogCaptureFixture,
) -> None:
    config = DatabaseConfig(url="postgresql://user:s3cret@db:5432/airadb?sslmode=require")

    with caplog.at_level(logging.INFO, logger="app.shared.infrastructure.db.engine"):
        create_engine(config)

    (record,) = [r for r in caplog.records if r.message == "database_engine_created"]
    assert record.db_host == "db"
    assert record.db_port == 5432
    assert record.db_name == "airadb"
    assert record.db_user == "user"
    assert record.db_ssl_mode == "require"
    assert "s3cret" not in str(record.__dict__)


def _self_signed_pem() -> str:
    # A syntactically valid CA certificate is enough: the context only loads it.
    key = ec.generate_private_key(ec.SECP256R1())
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "test-ca")])
    now = datetime.datetime.now(datetime.UTC)
    cert = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(1)
        .not_valid_before(now)
        .not_valid_after(now + datetime.timedelta(days=1))
        .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True)
        .sign(key, hashes.SHA256())
    )
    return cert.public_bytes(serialization.Encoding.PEM).decode()
