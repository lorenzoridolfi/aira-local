# Quali: botões de processamento dizem o que está acontecendo

Escopo: médio (front, 4 arquivos + testes). Design/Tasks pulados.

| ID | Requisito | Onde |
|---|---|---|
| QBN-01 | "Criar questionário" mostra "Criando questionário…" + spinner enquanto processa (header md+ e barra mobile) | `ObjectivesStep.tsx` |
| QBN-02 | "Usar questionário salvo" só desabilita, sem spinner | `ObjectivesStep.tsx` / `QuestionariosSalvosMenu` |
| QBN-03 | "Iniciar pesquisa" narra a fase (`processingMeta.subEtapaLabel`, a mesma do banner); antes do 1º `progress` = "Entrevistando personas…"; via `isLoading` do Button (desktop e mobile) | `QualiFormsView.tsx` |
| QBN-04 | Textos no `COPY.loading` (`creatingQuestionnaire`, `interviewing`, `synthesizing`, `executiveSynthesis`), "…" U+2026; `LABEL_POR_FASE` lê do COPY | `copy.ts`, `use-iniciar-pesquisa.ts` |
| QBN-05 | Fim/erro: volta ao texto original (endProcessing zera o processing) | testes |

Verificação: `ObjectivesStep.test.tsx`, `QualiFormsView.test.tsx` (fases desktop+mobile, outro fluxo não afeta), `use-iniciar-pesquisa.test.tsx`.
