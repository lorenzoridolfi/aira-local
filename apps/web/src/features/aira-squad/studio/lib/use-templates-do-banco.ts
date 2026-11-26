/**
 * Os templates do entregável que a biblioteca do banco tem (`GET /squad/v1/templates`, 22/10).
 *
 * A biblioteca do Studio desenha os templates do catálogo do front (`modulos-corpus.json`:
 * nomes, abas e componentes, que são código), mas a sessão só monta o entregável de um
 * template que o banco tem (`visual_artifact` de `category='readout'`), e o `PUT` recusa os
 * outros com 422. Daqui a tela sabe quais pode oferecer.
 *
 * `null` enquanto carrega ou se a leitura falhou: aí a tela não bloqueia nada (o `PUT` segue
 * sendo a guarda, e o erro dele diz o motivo).
 */

import { useMemo } from "react";

import useFetch from "@/hooks/use-fetch";

export const TEMPLATES_DO_BANCO = "/squad/v1/templates";

type Resposta = { path: string }[];

const crua = (r: Resposta): Resposta => r;

export function useTemplatesDoBanco(): ReadonlySet<string> | null {
  const { data } = useFetch<Resposta, Resposta>(TEMPLATES_DO_BANCO, crua);
  return useMemo(
    () => (Array.isArray(data) ? new Set(data.map((t) => t.path)) : null),
    [data],
  );
}
