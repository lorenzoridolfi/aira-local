"""Configuracao global da suite.

Liga o modo estrito de medicao de LLM antes de qualquer import do pacote: uma
chamada LLM sem `generation_usage_scope` + `llm_operation_scope` passa a levantar
em vez de virar log. `get_settings()` nao tem cache (`config.py`), entao a
variavel de ambiente basta.
"""

from __future__ import annotations

import os

os.environ.setdefault("LLM_USAGE_STRICT", "true")
