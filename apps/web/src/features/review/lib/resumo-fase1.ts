import type {
  AtributosResponse,
  GeradorPayload,
} from "@/features/synthetic-users/services/personas-api";
import type { ResumoFase1 } from "../types";

type CamposDoResumo = Pick<GeradorPayload, "nome_grupo" | "resumo_grupo" | "resumo_contexto_produto">;

function texto(v: unknown): string | undefined {
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
}

/** Guarda o resumo que a Fase 1 devolve; campo vazio fica de fora. */
export function resumoDaFase1(
  resp: Partial<Pick<AtributosResponse, "nome_grupo" | "resumo_grupo" | "resumo_contexto_produto">>,
): ResumoFase1 | undefined {
  const resumo: ResumoFase1 = {};
  const nomeGrupo = texto(resp.nome_grupo);
  const resumoGrupo = texto(resp.resumo_grupo);
  const resumoContextoProduto = texto(resp.resumo_contexto_produto);
  if (nomeGrupo) resumo.nomeGrupo = nomeGrupo;
  if (resumoGrupo) resumo.resumoGrupo = resumoGrupo;
  if (resumoContextoProduto) resumo.resumoContextoProduto = resumoContextoProduto;
  return Object.keys(resumo).length > 0 ? resumo : undefined;
}

/** Os campos do resumo no payload da geração (Fase 2); vazio é omitido. */
export function camposDoResumo(resumo: ResumoFase1 | undefined): CamposDoResumo {
  const campos: CamposDoResumo = {};
  const nomeGrupo = texto(resumo?.nomeGrupo);
  const resumoGrupo = texto(resumo?.resumoGrupo);
  const resumoContextoProduto = texto(resumo?.resumoContextoProduto);
  if (nomeGrupo) campos.nome_grupo = nomeGrupo;
  if (resumoGrupo) campos.resumo_grupo = resumoGrupo;
  if (resumoContextoProduto) campos.resumo_contexto_produto = resumoContextoProduto;
  return campos;
}
