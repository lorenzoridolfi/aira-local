"""In-memory ``CatalogCacheInvalidator``: records the keys invalidated, can be made to fail."""


class RecordingCatalogCacheInvalidator:
    def __init__(self, *, fail: bool = False) -> None:
        self.workflows: list[str] = []
        self.participants: list[str] = []
        self.fail = fail

    async def invalidate_workflow(self, key: str) -> None:
        if self.fail:
            raise ConnectionError("cache unavailable")
        self.workflows.append(key)

    async def invalidate_participant(self, key: str) -> None:
        if self.fail:
            raise ConnectionError("cache unavailable")
        self.participants.append(key)
