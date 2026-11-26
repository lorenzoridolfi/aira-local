# Tasks — briefing na geração de personas

Checkout principal, branch `fix/api-personas-briefing-na-geracao`. Node 24.15. Testes só dos
arquivos tocados. ⚠ `gerador_personas.py` tem uma alteração local do usuário
(`# temperature=0.3` em `_gerar_atributos`, ~linha 339): não tocar nem reverter; fica fora dos
commits.

| # | Tarefa | Onde | Depende | Reqs |
| --- | --- | --- | --- | --- |
| T1 | Payload + repasse + blocos no prompt da Fase 2 + `perfil_grupo` carimbado | `adapters/http/schemas.py`, `routes/personas*.py`, `gerar_direto_stream_service.py`, `persona_generation.py`, `gerador_personas.py`, `orquestracao_service.py` | — | BG-01..04 |
| T2 | Cotas por porcentagem no prompt e na correção | `gerador_personas.py` | T1 | BG-05 |
| T3 | Adapter leva renda/filhos/gerações/regiões/bairros, sem correção determinística deles | `gerador_personas.py` | T1 | BG-06 |
| T4 | Lambda: handler + layer + teste de paridade | `apps/microservices/persona/aira-persona-orchestration`, `apps/microservices/layers/aira-persona-domain-layer`, teste | T1–T3 | BG-09 |
| T5 [P] | Front: separador de valores de chip com leitura legada | `apps/web/src/features/review` | — | BG-08 |
| T6 [P] | Front: guardar e enviar resumo/nome/contexto da Fase 1 | `ReviewAttributesView.tsx`, tipos, serviços | contrato BG-01 | BG-07 |

Backend T1→T4 num agente; front T5+T6 noutro, em paralelo.
