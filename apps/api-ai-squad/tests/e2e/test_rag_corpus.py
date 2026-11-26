"""The client corpus over the real app (spec ``api-ai-squad-v4-rag-do-cliente``): the routes
are mounted, the session refuses an attachment the tenant does not own, and without
``KNOWLEDGE_BUCKET`` the upload answers 503 while the rest works (RAG-02, RAG-11)."""

from uuid import uuid4

from tests.e2e.conftest import WORKFLOW_KEY, Api

FILE = ("contrato.md", b"# Contrato\n\nPrazo de 90 dias.", "text/markdown")


async def test_without_a_bucket_the_upload_is_503_and_the_rest_answers(api_only: Api) -> None:
    headers = api_only.headers()

    name, data, media_type = FILE
    upload = await api_only.client.post(
        "/squad/v1/rag/attachments",
        params={"filename": name},
        content=data,
        headers={**headers, "Content-Type": media_type},
    )
    listed = await api_only.client.get("/squad/v1/rag/documents", headers=headers)
    searched = await api_only.client.post(
        "/squad/v1/rag/search",
        json={"space": "deliverable", "query": "prazo", "session_id": str(uuid4())},
        headers=headers,
    )

    assert upload.status_code == 503
    assert (listed.status_code, listed.json()) == (200, [])
    # The search answers (a session without a deliverable is 404 of the use case, ANX-51).
    assert searched.status_code == 404
    assert searched.json()["detail"] == "deliverable not found"


async def test_a_session_with_an_unknown_attachment_is_404_and_creates_nothing(
    api_only: Api,
) -> None:
    headers = api_only.headers()
    response = await api_only.client.post(
        "/squad/v1/session",
        json={"challenge": "vale a pena?", "squad": WORKFLOW_KEY, "attachment_ids": [str(uuid4())]},
        headers=headers,
    )

    assert response.status_code == 404
    sessions = (await api_only.client.get("/squad/v1/session", headers=headers)).json()
    assert sessions == []


async def test_the_source_chip_route_is_not_shadowed(api_only: Api) -> None:
    response = await api_only.client.get(
        "/squad/v1/knowledge/nao-existe/arquivo.md", headers=api_only.headers()
    )
    assert response.status_code == 404
    assert response.json()["detail"] != "document not found"
