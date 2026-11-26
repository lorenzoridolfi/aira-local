/**
 * use-ensure-group-questionnaire.ts — garante que existe um conjunto de
 * blocos do questionário para o grupo atual em `review.questionnaireBlocks`,
 * seedando idempotentemente a partir de mocks quando disponíveis.
 *
 * A lógica era inline em `QualiFormsView`, com estado defensivo via
 * `useRef` — isolada aqui para ficar idempotente, testável e reutilizável.
 */

import { useEffect, useRef } from "react";
import {
  MOCK_OUVINTES_BLOCKS,
  MOCK_DONOS_VEICULOS_VIBRA_BLOCKS,
  MOCK_MECANICOS_VIBRA_BLOCKS,
  seedGroupQuestionnaire,
  type QuestionnaireBlock,
} from "@/mocks"; // @mock
import { useReview } from "@/providers/ReviewContext";

const MOCK_BLOCKS_BY_GROUP: Record<string, QuestionnaireBlock[] | undefined> = {
  "ouvintes-mundo-livre": MOCK_OUVINTES_BLOCKS,
  "donos-veiculos-vibra": MOCK_DONOS_VEICULOS_VIBRA_BLOCKS,
  "mecanicos-vibra": MOCK_MECANICOS_VIBRA_BLOCKS,
};

interface EnsureArgs {
  groupId: string;
  groupLabel: string;
  objetivo?: string;
}

export function useEnsureGroupQuestionnaire({ groupId, groupLabel, objetivo }: EnsureArgs) {
  const { review, setReview } = useReview();
  const seededRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!review) return;
    if (seededRef.current.has(groupId)) return;

    const blocks = review.questionnaireBlocks ?? [];
    if (blocks.some((b) => b.scope === groupId)) {
      seededRef.current.add(groupId);
      return;
    }

    const realBlocks = MOCK_BLOCKS_BY_GROUP[groupId];
    const seedBlocks = realBlocks
      ? realBlocks.map((b) => ({ ...b, scope: groupId }))
      : seedGroupQuestionnaire(groupId, groupLabel, objetivo ?? "");

    seededRef.current.add(groupId);
    setReview({
      ...review,
      questionnaireBlocks: [...blocks, ...seedBlocks],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupId, review?.questionnaireBlocks]);
}
