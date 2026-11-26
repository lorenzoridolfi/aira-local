"""Draft-mode save: the version decision of a save that never publishes (decision AD-15).

Same table as ``writer.gravar_squad`` of ``apps/api-ai-squad`` (the ingestor's
``versioning.plan``), used by the Studio's ``PUT /squad/studio/squads/{slug}``:

- no identity → ``CREATED``: identity + v1 draft;
- a draft, same content → ``UNCHANGED``;
- a draft, different content → ``DRAFT_SAVED``: the draft is rewritten in place;
- only a published version, same content → ``UNCHANGED``;
- only a published version, different content → ``DRAFT_CREATED``: version ``max + 1`` is
  inserted as a draft and the published pointer stays where it is;
- an identity with no version at all → ``DRAFT_CREATED`` (its v1, as a draft).

With a draft beside a published version, the draft is what the author is editing, so it is
the one compared. "Same" is the canonical comparison of "nothing changed" (:mod:`.canonical`),
the one :meth:`SaveEntity.update` uses.
"""

from .canonical import same_content
from .entities import EntityBody
from .results import SaveAction


def draft_save_action(
    body: EntityBody,
    *,
    exists: bool,
    draft: EntityBody | None,
    published: EntityBody | None,
) -> SaveAction:
    """What a draft-mode save of ``body`` does, given what its identity already has."""
    if not exists:
        return SaveAction.CREATED
    if draft is not None:
        return SaveAction.UNCHANGED if same_content(draft, body) else SaveAction.DRAFT_SAVED
    if published is not None and same_content(published, body):
        return SaveAction.UNCHANGED
    return SaveAction.DRAFT_CREATED
