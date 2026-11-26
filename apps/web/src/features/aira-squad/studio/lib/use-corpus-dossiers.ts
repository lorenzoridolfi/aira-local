import { useMemo } from "react";
import type { KnowledgeDoc, KnowledgeFolder } from "@/features/knowledge/knowledge-nav";
import { dossierDocs, dossierFolders } from "./dossier-to-knowledge";
import { useStudioStoreOptional } from "./studio-store";

const VAZIO: { docs: KnowledgeDoc[]; folders: KnowledgeFolder[] } = { docs: [], folders: [] };

/**
 * Os dossiês do corpus na forma que a seção Dossiês consome.
 *
 * Devolve listas VAZIAS quando não há corpus a mostrar — sem capability de
 * autoria, ou fora do StudioProvider. É por isso que ele usa
 * `useStudioStoreOptional`: a seção é a mesma para todo perfil, e só o feed do
 * corpus é condicional. O chamador chama sempre, sem `if` antes do hook.
 */
export function useCorpusDossiers(enabled: boolean): {
  docs: KnowledgeDoc[];
  folders: KnowledgeFolder[];
} {
  const store = useStudioStoreOptional();
  const dossiers = enabled ? store?.state.dossiers : undefined;
  return useMemo(
    () =>
      dossiers
        ? { docs: dossierDocs(dossiers), folders: dossierFolders(dossiers) }
        : VAZIO,
    [dossiers],
  );
}
