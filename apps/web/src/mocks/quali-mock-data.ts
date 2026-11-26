// @mock — remove when real API is connected
import type { QualiCardData } from "@/features/research/components/QualiCard";

export const MOCK_RESEARCHES: QualiCardData[] = [
  { id: "r1", title: "Hábitos digitais Gen Z 2026", generated_at: "2026-04-02", participants: 12 },
  { id: "r2", title: "Percepção de marca pós-rebranding", generated_at: "2026-03-28", participants: 8 },
  {
    id: "r3",
    title: "Entrevista com Ouvintes Mundo Livre FM",
    generated_at: "2026-04-10",
    participants: 20,
    clusterId: "ouvintes-mundo-livre",
  },
  {
    id: "r-donos-vibra",
    title: "Lubrax+ Auto Resolve — Donos de veículos",
    generated_at: "2026-04-13",
    participants: 4,
    clusterId: "donos-veiculos-vibra",
  },
  {
    id: "r-mecanicos-vibra",
    title: "Lubrax+ Auto Resolve — Mecânicos e prestadores",
    generated_at: "2026-04-12",
    participants: 6,
    clusterId: "mecanicos-vibra",
  },
];
