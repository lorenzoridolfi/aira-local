import { useCallback, useEffect, useRef } from "react";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";
import type { QuestionnaireBlock } from "@/mocks";
import { blocosCompletos } from "@/features/research/services/entrevistas-api";
import { gravarNoRascunho } from "@/features/quali-research/services/rascunho";

/** Espera depois da última edição: digitar uma pergunta não vira uma gravação por tecla. */
export const AUTOSAVE_MS = 800;

/**
 * Grava no rascunho da pesquisa o questionário editado no `/quali/forms`.
 *
 * `agendar` é chamado a cada edição do usuário (não num efeito sobre os blocos,
 * que também gravaria o questionário-semente do `useEnsureGroupQuestionnaire`).
 * Só a última edição dentro de `AUTOSAVE_MS` vai ao backend. Sair da tela com
 * gravação pendente grava na hora; `cancelar` descarta a pendente, para o início
 * da pesquisa, que já leva os blocos.
 *
 * Com `ativo` falso (edição de pesquisa existente, pesquisa já realizada, sem
 * grupo) não faz nada: nesses casos não há rascunho.
 */
export function useAutosaveQuestionario(grupoId: string, ativo: boolean) {
  const { accessToken } = useAuth();
  // O mesmo tenant do setup e da geração, que abriram o rascunho.
  const { customerHeaders } = useTenantScope();
  const pendente = useRef<{ timer: ReturnType<typeof setTimeout>; gravar: () => void } | null>(
    null,
  );

  const cancelar = useCallback(() => {
    if (pendente.current) clearTimeout(pendente.current.timer);
    pendente.current = null;
  }, []);

  const agendar = useCallback(
    (blocks: QuestionnaireBlock[]) => {
      if (!ativo) return;
      cancelar();
      const blocos = blocosCompletos(blocks.filter((b) => b.scope === grupoId));
      const gravar = () => {
        pendente.current = null;
        void gravarNoRascunho(grupoId, blocos, accessToken, customerHeaders);
      };
      pendente.current = { timer: setTimeout(gravar, AUTOSAVE_MS), gravar };
    },
    [ativo, grupoId, accessToken, customerHeaders, cancelar],
  );

  // Desmontar com edição pendente: grava já, em vez de perdê-la.
  useEffect(
    () => () => {
      const p = pendente.current;
      if (!p) return;
      clearTimeout(p.timer);
      p.gravar();
    },
    [],
  );

  return { agendar, cancelar };
}
