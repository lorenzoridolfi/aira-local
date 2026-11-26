# Decisões do usuário (gray areas)

Capturado em 2026-06-26 via discussão antes da spec.

| # | Pergunta | Decisão | Implicação |
| - | -------- | ------- | ---------- |
| 1 | Como identificar o grupo / isolar por usuário? | **Só `grupo_id` (sem filtro de `user_id`)** | Script de admin: busca o grupo por UUID em qualquer dono. NÃO reutilizar `db.listar_personas_por_grupo(grupo_id, user_id)` (exige user_id) nem `db.obter_persona(id, user_id)`. Consultar direto via `get_session()` + `select(Persona).where(Persona.grupo_id == grupo_id)`. |
| 2 | Formato de saída? | **Markdown legível** | Sem JSON/CSV. Espelhar visualmente a tela de detalhes (títulos `##`/`###`, labels PT-BR, listas, tabelas quando couber). |
| 3 | Dados fora do modal? | **Seções do modal + seções extras (tudo)** | 14 seções do modal como esqueleto + seções adicionais para o que o modal não mostra + rede de segurança "Outros dados" para chaves não mapeadas (garante 100% mesmo com drift de schema). |

## Não-decisões assumidas (defaults sensatos)

- **Nome do arquivo do script**: `exportar_personas_grupo.py` em `apps/api-personas-sinteticas-quali/scripts/`.
- **Flags CLI**: `--grupo-id` (obrigatório), `--output` (opcional; default stdout).
- **Campos vazios**: omitidos (não imprimir "N/A"), exceto na seção "Outros dados".
- **Conexão**: `database.get_session()` (mesmo engine otimizado para RDS/VPN do projeto).
- **Fonte de dados das personas**: campo `personas.dados` (JSON v3) + colunas da tabela `personas`. NÃO chamar o LLM nem regerar nada.

## Referências de exploração (já levantadas)

- **Schema do banco**: `models.py` (Persona L35-46, GrupoPersona L12-26), migrations `g7b8c9d0e1f2` (grupo_id/grupos_persona). Estrutura JSON de `dados` documentada no design.
- **Estrutura do modal**: `apps/web/src/components/shared/PersonaProfileSections.tsx` + `PersonaExplorerModal.tsx` (ProfileContent) + `ProfileHelpers.tsx`; tipos em `apps/web/src/features/users/types.ts`.
- **Padrão de script**: `apps/api-personas-sinteticas-quali/scripts/seed_user.py`; conexão via `database.get_session()`; config via `config.py`.
</content>
