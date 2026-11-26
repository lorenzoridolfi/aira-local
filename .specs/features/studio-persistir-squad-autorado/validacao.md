# Validação final — T14

Data: 2026-09-23. Branch `feat/studio-persistir-squad-autorado`.

## Portões

Critério: **igualdade com a baseline**, conferida por `diff` de LISTA de falhas — nunca
por contagem. Nenhum dos portões estava verde antes desta entrega.

| Portão | Baseline (T0) | Final (T14) | Veredicto |
| --- | --- | --- | --- |
| `pnpm --filter api-ai-squad test` | 17 falhas / 1625 | 17 falhas / **1640** | lista IDÊNTICA |
| `-m pg` | 59 falhas / 228 | 59 falhas / **290** | MESMO conjunto |
| `pnpm --filter web typecheck` | 0 erros | **0 erros** | verde |
| `npx tsc -b` (o que o pipeline roda) | 0 erros | **0 erros** | verde |
| `web test` — pasta `studio/` isolada | — | **589/589, 47 arquivos** | verde |
| `web test` — suíte completa | 3 falhas / 4377 | 6 falhas / 4421 | ver abaixo |

**+139 testes no lado verde** (77 no backend, 62 no front), e nenhuma falha nova.

### Sobre as 6 da suíte completa do web

A suíte do web **não é determinística** (ver o adendo do `baseline.md`: 3, 8 e 15 falhas
em execuções do MESMO commit). O critério corrigido é:

1. **arquivo isolado decide regressão** — `studio/` deu 589/589;
2. **a suíte completa só mostra se um arquivo NOVO entrou na lista dos instáveis.**

As 6 estão em 2 arquivos, ambos já na lista conhecida: `SquadSessionCard` (2, presentes
já na baseline) e `ComposeView` (4, do conjunto que oscila). **Nenhum arquivo novo
entrou.**

## Contrato cruzado front × back

Verificação que nenhum teste dos dois lados fazia sozinho — cada um afirmava contra a
própria fixtura:

```
campos de SquadDoPainel (Pydantic, em runtime)  ==  CHAVES_ACEITAS (teste do front)
→ 19 de 19, batem campo a campo
```

Para repetir:

```bash
# back
cd apps/api-ai-squad && AI_CREW_DB_SCHEMA=ai_crew CREW_DB_SCHEMA=crew \
  .venv/bin/python -c "import sys;sys.path[:0]=['src','.'];import conftest;\
from routes.studio import SquadDoPainel;print('\n'.join(sorted(SquadDoPainel.model_fields)))"
# front
sed -n '/^const CHAVES_ACEITAS/,/^\];/p' \
  apps/web/src/features/aira-squad/studio/lib/studio-payload.test.ts | grep -oE '"[a-z_]+"'
```

## UAT

**A UAT no navegador NÃO foi executada**, e não por opção: a credencial AWS está
expirada, o `api-ai-squad` lê `DATABASE_URL` exclusivamente do Secret Manager, e o login
exige o Keycloak externo da MJV (VPN). É limitação de ambiente.

No lugar dela, o serviço foi **subido de verdade** (uvicorn, não `TestClient`) contra o
Postgres local, e a rota exercitada pelo fio:

| Verificação | Resultado |
| --- | --- |
| `PUT` com o payload no formato do front | 200 `{version:1, status:"draft", acao:"criar_identidade"}` |
| a decisão digitada, no banco | `objective_decision = "Entrar ou não no mercado B2B?"` |
| dono e procedência | `tenant_id`, `created_by`, `origin='panel'`, `source_path` nulo |
| papéis gravados | `analista \| expert \| lê números` |
| idempotência (mesmo PUT) | `acao:"inalterado"`, **1 versão só** |
| 401 sem identidade | ✅ |
| 422 nome vazio · `tenant_id` no corpo · `briefing` | ✅ (`extra_forbidden`) |
| 409 outro autor, mesmo cliente | ✅, com slug e autor na mensagem |
| 502 da sugestão com provider `stub` | mensagem OPACA ao cliente; `model=stub:stub` e o motivo real só no log |

**O que continua sem prova:** o caminho pela UI (diálogo → "Montar do zero" → preencher →
"Sugerir") e a sugestão com uma LLM de verdade — o `stub` não faz saída estruturada, então
o 502 acima é o comportamento correto, não a sugestão funcionando. Ambos exigem a stack de
pé e são o primeiro item a fazer em ambiente com AWS/VPN.
