# 045 — `pnpm infra:bootstrap` e `pnpm dev` quebrados

**Sintomas (06/11/2026, branch main, Node 24.15):**
1. `pnpm infra:bootstrap` → `credenciais ausentes: AZURE_OPENAI_API_KEY` com a chave preenchida no `.env` da raiz.
2. `pnpm dev` → api-ai-squad aborta (`.venv/bin/pip: No such file or directory`) e o turbo derruba o resto.

**Escopo:** só scripts de dev local + injeção do secret no api-ai-squad. Sem mudança de produção.
