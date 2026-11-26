// @mock — entregáveis de squad usados pelo picker de anexos do PromptBar
// (portado do web-demo; fiar aos dados reais depois). Ver attachments/picker-model.
import type { SquadDeliverable } from "@/features/workspaces/components/attachments/types";

export const MOCK_SQUAD_DELIVERABLES: SquadDeliverable[] = [
  {
    id: "d01",
    name: "Ideário do workshop de retornáveis",
    squadId: "squad-innovation-v3",
    date: "2026-06-09",
    files: ["sintese-do-ideario.md"],
    folders: [
      {
        name: "Fases do processo",
        files: [
          "01-explorar-o-desafio.md",
          "02-divergir-ideias.md",
          "03-priorizar.md",
          "04-plano-de-acao.md",
        ],
      },
    ],
  },
  {
    id: "d02",
    name: "Jornada e dores do consumidor de retornáveis",
    squadId: "squad-innovation-v3",
    date: "2026-06-06",
    files: ["mapa-de-jornada.md"],
    folders: [
      { name: "Fases do processo", files: ["01-entrevistas.md", "02-dores-priorizadas.md"] },
    ],
  },
];
