/**
 * Os componentes do entregável que o banco tem (`GET /squad/v1/componentes`, 29/10): os
 * `visual_artifact` de `category='modulo'` publicados, com o contrato de cada um, no molde
 * de `use-templates-do-banco.ts`.
 *
 * A biblioteca do Studio desenha os componentes do catálogo do front (`modulos-corpus.json`),
 * mas o `PUT` do squad recusa, com 422, uma estrutura com componente que o banco não publicou.
 * Daqui a Estrutura sabe o que pode oferecer no Adicionar componente
 * (`modulosDisponiveis`, opção `noBanco`).
 *
 * `null` enquanto carrega, se a leitura falhou ou enquanto a rota não existe (Frente B, T9):
 * aí a tela não bloqueia nada, e o `PUT` segue sendo a guarda, com o motivo no toast.
 */

import { useMemo } from "react";

import useFetch from "@/hooks/use-fetch";

export const COMPONENTES_DO_BANCO = "/squad/v1/componentes";

/** Um componente como a rota o devolve, ordenado por `slug`. */
export interface ComponenteDoBanco {
  slug: string;
  /** `library/visual-artifacts/modulos/<slug>/contrato.json`. */
  path: string;
  /** O `contrato.json` publicado; `{}` quando o artefato não tem contrato. */
  contrato: Record<string, unknown>;
}

type Resposta = ComponenteDoBanco[];

const crua = (r: Resposta): Resposta => r;

export function useComponentesDoBanco(): ReadonlySet<string> | null {
  const { data } = useFetch<Resposta, Resposta>(COMPONENTES_DO_BANCO, crua);
  return useMemo(
    () => (Array.isArray(data) ? new Set(data.map((c) => c.slug)) : null),
    [data],
  );
}
