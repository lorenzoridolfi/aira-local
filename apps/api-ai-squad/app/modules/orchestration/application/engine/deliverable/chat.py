"""Prompts of the session chat (RT-01): the legacy ``CrewRunner.answer`` composition.

Legacy (``apps/api-ai-squad/src/engine/runner.py:851``)::

    user = (
        f'Desafio original: "{challenge}".\\n\\n'
        f"Resultado da sessão:\\n{context or '(vazio)'}\\n\\n"
        + (f"Conversa até agora:\\n{history}\\n\\n" if history else "")
        + f"Pergunta do cliente: {question}"
    )

The texts are the verbatim ``chat_*.v1.txt`` of ``deliverable/prompts``; this module only
assembles them, byte for byte as the legacy did (golden ``chat_user_*``).

The ``rag`` mode (spec ``api-ai-squad-v4-chat-do-entregavel-rag``, CHR-02, CHR-10) has no
legacy: ``chat_user_rag`` swaps the session result for the deliverable's passages, each one a
``chat_passage`` with its section, under a block that marks them as reference material, not
instructions (as RAG-12 does for the lens). Golden ``chat_user_rag_*``.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from string import Template

from app.modules.orchestration.application.ports.outbound.knowledge import KnowledgePassage
from app.modules.orchestration.application.ports.outbound.prompts import PromptRepository
from app.modules.orchestration.domain.chat import chat_passage_section

CHAT_SYSTEM = "chat_system"
CHAT_USER = "chat_user"
CHAT_HISTORY = "chat_history"
CHAT_UNAVAILABLE = "chat_unavailable"
CHAT_USER_RAG = "chat_user_rag"
CHAT_PASSAGE = "chat_passage"
PASSAGE_SEPARATOR = "\n\n"
EMPTY_CONTEXT = "(vazio)"


@dataclass(frozen=True, slots=True)
class ChatPrompts:
    prompts: PromptRepository

    def system(self) -> str:
        """``_CHAT_SYSTEM`` of the legacy runner."""
        return self.prompts.get(CHAT_SYSTEM).text

    def user(self, *, challenge: str, context: str, question: str, history: str) -> str:
        """The user message: the challenge, the session result (``(vazio)`` when there is
        none), the conversation so far (only when there is one) and the question."""
        return Template(self.prompts.get(CHAT_USER).text).substitute(
            challenge=challenge,
            context=context or EMPTY_CONTEXT,
            history_block=self._history_block(history),
            question=question,
        )

    def user_rag(
        self,
        *,
        challenge: str,
        passages: Sequence[KnowledgePassage],
        question: str,
        history: str,
    ) -> str:
        """The user message of the ``rag`` mode (CHR-01, CHR-02): as :meth:`user`, with the
        deliverable's passages, in rank order, in place of the whole session result."""
        return Template(self.prompts.get(CHAT_USER_RAG).text).substitute(
            challenge=challenge,
            passages=self.passages(passages),
            history_block=self._history_block(history),
            question=question,
        )

    def passages(self, passages: Sequence[KnowledgePassage]) -> str:
        """Each passage as ``[seção: …]`` + its content, best first, a blank line apart."""
        template = Template(self.prompts.get(CHAT_PASSAGE).text)
        return PASSAGE_SEPARATOR.join(
            template.substitute(
                section=chat_passage_section(passage.section_path), content=passage.content
            )
            for passage in passages
        )

    def _history_block(self, history: str) -> str:
        """The conversation so far, only when there is one."""
        if not history:
            return ""
        return Template(self.prompts.get(CHAT_HISTORY).text).substitute(history=history)

    def unavailable(self, error: str) -> str:
        """The answer stored and returned when the model call failed (non-terminal)."""
        return Template(self.prompts.get(CHAT_UNAVAILABLE).text).substitute(error=error)
