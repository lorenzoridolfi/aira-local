# Plano 05 — Hidratação do ReviewContext via backend

> **Prioridade:** P1 — F5 hoje derruba o estudo inteiro.
> **Esforço estimado:** 1 semana.
> **Dependências:** Planos 01, 03 (precisamos ter persona+questionnaire no backend para hidratar).

---

## Objetivo

Substituir o `sessionStorage["aira:review-state"]` (volátil, frágil) por hidratação do `ReviewContext` via backend. Backend é fonte única; frontend rehidrata no boot da app a partir de `project_id` da URL. Adicionar **guard routes** que validam contexto antes de renderizar.

## Vertical slice mínima

**Cenário:** usuário cria estudo → fecha browser → reabre `/personas/abc-123` → frontend faz `GET /projects/abc-123` → restaura groups, fase, atributos, personas → tela renderiza igual ao último estado.

**Critério:** zero perda de progresso em refresh, navegação direta por URL, ou troca de aba do browser.

## Solução

### Modelo de URL com `project_id`

Hoje as rotas são aninhadas por fluxo mas **sem identificação do projeto** (ver `App.tsx`): `/personas`, `/personas/briefing`, `/personas/selecao`, `/quali`, `/quali/setup`, `/quali/forms`, `/quali/research`. O estado vem todo de `sessionStorage["aira:review-state"]`. Mudar para incluir `project_id` e separar cleanly:

```
/projects/:project_id/personas/briefing
/projects/:project_id/personas/selecao
/projects/:project_id/quali/setup
/projects/:project_id/quali/forms
/projects/:project_id/quali/research
```

Compatibilidade: rotas atuais sem ID redirecionam para último projeto ativo (lookup via `aira:last_project_id` em localStorage). Redirects legados de `/attributes`, `/audience`, `/research` continuam válidos e apontam para `/personas/briefing`, `/quali/forms`, `/quali/research` dentro do projeto ativo.

### Endpoint de hidratação

```
GET /api/projects/:id
→ {
    project: { id, name, descricao, objetivos, template_slug, phase, ... },
    groups: [
      { id, label, description, participantes, attributes: [...], questionnaire: {...} }
    ],
    personas: [...],          // se phase >= "personas"
    interview: {...}           // se phase === "interviews"
  }
```

**Cache:** SWR/React Query com `revalidateOnFocus: true` e `revalidateOnReconnect: true`. Atualização local otimista para edições de label/descrição.

### Guard routes

```tsx
function RequiresProject({ children }) {
  const { project_id } = useParams();
  const { data, error, isLoading } = useProject(project_id);
  if (isLoading) return <ProjectSkeleton />;
  if (error?.status === 404) {
    toast.error("Projeto não encontrado.");
    return <Navigate to="/" replace />;
  }
  return <ReviewProvider project={data}>{children}</ReviewProvider>;
}

function RequiresPhase({ minPhase, children }) {
  const { phase } = useReview();
  if (!phaseReached(phase, minPhase)) {
    toast.info("Continue de onde parou.");
    return <Navigate to={`./${currentPhasePath(phase)}`} replace />;
  }
  return children;
}
```

### Sync bidirecional

- Edições locais (label de grupo, atributo, questão) → debounce 800ms → `PATCH` → otimista no cache.
- Falha de PATCH → toast com retry action (já existe `useMutation` em `feedback-refactor`).

## Arquivos a criar/modificar

### Backend
- `backend/routes/projects.py` — `GET/POST/PATCH /projects/:id`
- `backend/services/project_service.py` — orquestra leitura aninhada (project + groups + ...)
- `backend/db/migrations/0004_projects.py` — `projects`, `project_phase_log`
- `backend/schemas/project.py` — Pydantic com `phase` enum

### Frontend
- `src/features/projects/services/project-service.ts`
- `src/features/projects/hooks/use-project.ts`
- `src/features/projects/components/RequiresProject.tsx` — guard
- `src/features/projects/components/RequiresPhase.tsx` — guard
- Modificar: `src/providers/ReviewContext.tsx` — remover `sessionStorage` + debounce 300ms, hidratar via prop
- Modificar: `src/App.tsx` — envelopar rotas aninhadas existentes com `:project_id` + guards (ver topologia atual de `/personas/*` e `/quali/*`)
- Modificar: todos os views (`HomePersonasView`, `HomeQualiView`, `ReviewView`, `UsersView`, `QualiResearchView`, `QualiFormsView`, `ResearchView`) — usar `useReview()` hidratado
- Remover: leituras de `sessionStorage["aira:review-state"]` + `MOCK_REVIEW_STATE` seed

## Ordem de execução

1. Backend: migration `projects` + endpoints CRUD (1d)
2. Backend: endpoint `GET /projects/:id` aninhado (1d)
3. Frontend: service + hook (1d)
4. Frontend: guards `RequiresProject`/`RequiresPhase` (1d)
5. Frontend: refactor `ReviewContext` para hidratar via prop (1d)
6. Frontend: refactor router para `/projects/:id/...` (0.5d)
7. Frontend: redirect compat `/personas` → último projeto (0.5d)
8. Sync bidirecional com debounce (0.5d)
9. E2E test: criar projeto → F5 em cada fase → estado restaurado (0.5d)

## Critérios de aceite

- [ ] F5 em qualquer rota mantém todos os dados.
- [ ] Navegação direta para `/projects/:id/personas` sem ter passado por atributos → 404 ou redirect com toast.
- [ ] Edição de label de grupo persiste em <1s.
- [ ] Falha de PATCH mostra toast com retry funcional.
- [ ] Zero leitura de `sessionStorage["aira:review-state"]` no codebase.
- [ ] Última URL ativa salva em `localStorage["aira:last_project_id"]` para deeplink.
- [ ] Compat: `/personas` sem ID → redirect para último.

## Métricas

| Métrica | Threshold |
|---|---|
| GET /projects/:id p95 | ≤500ms |
| Hydratação completa do app | ≤1.5s p95 |
| Taxa de erro de PATCH | ≤2% |
| Zero perda de edição em F5 | confirmado E2E |

## Riscos

| Risco | Mitigação |
|---|---|
| Refactor de router quebra deeplinks existentes | Manter rotas antigas como redirects por 1 release |
| Race condition entre PATCH otimista e GET refetch | React Query handle (revalidate + invalidate) |
| Estado de modal aberto perde-se em F5 | Aceitar — modais não devem ter estado crítico fora do form |
| Conflito com worktree `routes-refactor` | Sincronizar com refactor já em curso (memória `project_routes_refactor.md`) |

## Skills

- Memory check: `project_routes_refactor.md` — refactor já tem rotas aninhadas; este plano se alinha.
- `superpowers:executing-plans` para coordenar com refactor em curso
- `aira-ux-writing` para mensagens de redirect/erro
