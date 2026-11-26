# api-ai-squad-v4 — `PUT /squad/studio/squads/{slug}` (porta do `api-ai-squad`)

Origem: `apps/api-ai-squad/src/routes/studio.py` (`gravar_squad`, `SquadDoPainel`,
`_para_documentos`) + `src/ai_crew/writer.py` (`gravar_squad`, `pausa_do_hitl`).
Chamado pelo "propor do motor" do Estúdio (`apps/web/.../studio/plan/propor-do-motor.ts`,
`studio/lib/studio-api.ts`): uma vez com `members: []`, de novo com o elenco sugerido.

## Requisitos
- SSP-01 Corpo = `SquadDoPainel` exato (extra → 422): `name` (obrigatório, não vazio após
  trim), `recipe_slug` (obrigatório), `description`="", `language`="pt-BR",
  `orchestrator_title`="Facilitador", `synthesizer_agent`, `quality_gate_enabled`=false,
  `quality_gate_rubric`, `context`="", `posture`[], `backbone`="", `recipe_origin`,
  `objective_goal/decision/truth`, `context_strategic`,
  `roles[{role_id, archetype="", hint="", min_count, max_count, ordinal}]`,
  `phases[{phase_id, name="", primitive="", participants[], tasks{str:str}, rounds[],
  slots{str:str}, artifact, variant, gate, hitl: bool=false, ordinal}]`,
  `members[{role, agent, dossier, ordinal}]`.
- SSP-02 Tradução para o corpo do squad do v4: members → `{role_id, agent_slug,
  dossier_slug, ordinal}`; `hitl` true→"manual", false→"nunca"; `synthesizer_agent` →
  `synthesizer_fallback_agent_slug`; `recipe_origin` = `recipe_origin or recipe_slug`.
- SSP-03 Semântica de RASCUNHO (a do writer original): sem identidade → cria v1 `draft`
  (`criar_identidade`); última versão é rascunho e igual → `inalterado`; rascunho e difere →
  regrava (`atualizar_rascunho`); só publicada, difere → nova vN+1 `draft`
  (`criar_rascunho`); só publicada e igual → `inalterado`. Nunca publica (publicar é
  `/api/v1/admin/workflows/{key}/versions/{v}/publish`).
- SSP-04 Mescla: na atualização, campos que o painel NÃO tem (`readout_template`, extras de
  fase `task/budget/consolidate/writer/completion_criteria`, `dossier` não informado não
  apaga?) — preservar do estado atual o que o painel não carrega; o que o painel carrega
  substitui.
- SSP-05 Resposta 200 `{slug, version, status, acao}` com `acao` no vocabulário da rota
  original. 422 nome vazio / corpo inválido / agente ou dossiê inexistente (invalid_reference
  do v4); 404 nunca (é upsert).
- SSP-06 Padrão v4: `require_mjv_admin` (AD-1) e acervo por `x-customer-id` (A-6: ausente =
  compartilhado). Desvio documentado do original (lá: tenant resolvido, sem mjv-admin, 409 por
  autor) — no v4 o squad gravado precisa ser o mesmo que `GET /squad/v1/squads/{slug}` lê.

## Design (padrão v4)
- Aplicação: capacidade "salvar rascunho" no caso de uso de gravação do admin (porta de
  entrada + regra de domínio pura para a decisão criar/regravar/nova versão/inalterado),
  reutilizando a escrita existente (`VersionWriter.rewrite_draft` / inserção) — sem SQL novo
  se a escrita já suporta inserir versão `draft`.
- Interface: `compat/studio_squads_router.py` (tradução SSP-01/02 + mescla SSP-04 com
  `GetEntity`, como AD-10), incluído em `compat/router.py`.
- Testes: domínio (decisão), caso de uso com fakes, rota (unit) e e2e.
