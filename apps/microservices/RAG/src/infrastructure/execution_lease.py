"""Share request-lease renewal between CLI and Lambda execution boundaries."""

import threading

from infrastructure.repository import BusinessRepository


class LeaseHeartbeat:
    """Renew one request lease until execution reaches a terminal boundary.

    Attributes:
        repository: Persistence adapter owning the lease operation.
        request_id: Idempotent request identifier.
        owner_id: Current lease owner identifier.
        lease_seconds: Duration granted by each successful renewal.
    """

    def __init__(
        self,
        repository: BusinessRepository,
        request_id: str,
        owner_id: str,
        lease_seconds: int,
    ) -> None:
        """Configure periodic lease renewal for one owned request.

        Args:
            repository: Persistence adapter used for renewals.
            request_id: Idempotent request identifier.
            owner_id: Current lease owner identifier.
            lease_seconds: Positive duration granted by each renewal.
        """
        self.repository = repository
        self.request_id = request_id
        self.owner_id = owner_id
        self.lease_seconds = lease_seconds
        self._stop = threading.Event()
        self._error: Exception | None = None
        self._thread = threading.Thread(
            target=self._run,
            name=f"lease-{request_id}",
            daemon=True,
        )

    def start(self) -> None:
        """Start the background renewal loop."""
        self._thread.start()

    def stop(self) -> None:
        """Stop renewal and wait for the worker to finish."""
        self._stop.set()
        self._thread.join()

    def raise_if_failed(self) -> None:
        """Propagate a renewal failure before request completion.

        Raises:
            RuntimeError: If the renewal thread lost or failed to extend the lease.
        """
        if self._error is not None:
            raise RuntimeError(
                f"Lease renewal failed for request {self.request_id}."
            ) from self._error

    def _run(self) -> None:
        """Renew before expiry and retain the first renewal error."""
        interval = max(0.1, self.lease_seconds / 3)
        while not self._stop.wait(interval):
            try:
                self.repository.renew_request(
                    self.request_id,
                    self.owner_id,
                    lease_seconds=self.lease_seconds,
                )
            except Exception as error:
                self._error = error
                self._stop.set()


