"""Load and validate squad-authored dossier documents."""

from pathlib import Path


def load_dossier(root: Path, path: str) -> str:
    """Load one project-confined, non-empty Markdown dossier.

    Args:
        root: Absolute project root.
        path: Repository-relative dossier path.

    Returns:
        Exact authored Markdown content.

    Raises:
        ValueError: If the path escapes the root, is not Markdown, or is empty.
        FileNotFoundError: If the dossier does not exist.
    """
    resolved = (root / path).resolve()
    if not resolved.is_relative_to(root):
        raise ValueError(f"Dossier reference outside project root: {path}")
    if resolved.suffix.lower() != ".md":
        raise ValueError(f"Dossier must be Markdown: {path}")
    if not resolved.is_file():
        raise FileNotFoundError(f"Required dossier does not exist: {resolved}")
    content = resolved.read_text(encoding="utf-8")
    if not content.strip():
        raise ValueError(f"Dossier cannot be empty: {path}")
    return content
