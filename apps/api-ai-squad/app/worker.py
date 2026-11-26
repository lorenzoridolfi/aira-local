"""Standalone worker process: ``python -m app.worker`` (``APP_MODE=worker``, FONTE §11).

Runs the background worker and the lease recovery without an HTTP server, and stops
gracefully on SIGTERM/SIGINT (the ECS stop timeout must exceed ``SHUTDOWN_GRACE_SECONDS``).
"""

import asyncio

from app.bootstrap.container import build_container
from app.bootstrap.env_secret import load_shared_secret_into_env
from app.bootstrap.observability import instrument_engine, setup_observability
from app.bootstrap.settings import AppMode, Settings


async def run_worker(settings: Settings) -> None:
    worker_settings = settings.model_copy(update={"app_mode": AppMode.WORKER})
    setup_observability(worker_settings)
    container = await build_container(worker_settings)
    instrument_engine(container.engine)
    try:
        await container.start()
        if container.worker is not None:
            await container.worker.run_until_signal()
    finally:
        await container.aclose()


def main() -> None:
    load_shared_secret_into_env()
    asyncio.run(run_worker(Settings()))


if __name__ == "__main__":
    main()
