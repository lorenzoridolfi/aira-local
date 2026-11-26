/**
 * Núcleo comum dos relatórios de uso da LLM (grupo de personas e pesquisa), só para
 * `mjv-admin` — a tela esconde o item dos outros papéis e o backend devolve 403 de qualquer
 * jeito. Specs `api-personas-relatorio-uso-llm` (PRL-23) e
 * `api-personas-relatorio-llm-pesquisa` (PRP-10).
 */
import { apiFetch, ApiError } from '@/lib/api';
import { problemDetail } from '@/features/aira-squad/lib/squad-engine';

/** Um relatório de uso da LLM, pronto para baixar. */
export interface RelatorioLlm {
  /** Nome do arquivo no formato do backend: `<prefixo>-<AAAA-MM-DD>-<id curto>.md`. */
  filename: string;
  /** O relatório em markdown, como o backend o devolveu. */
  conteudo: string;
}

/**
 * Baixa o markdown de `path` e monta o nome do arquivo.
 *
 * Pelo `apiFetch` com `responseType: 'blob'` (o markdown sai do blob), para ter o refresh +
 * retry do 401 — sem ele, token expirado na aba virava 401 do gateway no download.
 *
 * Falha vira `ApiError(status, …)`. No 404 a mensagem é o `detail` do backend (ex.: nada
 * registrado), ou vazia quando o corpo não o traz; nos demais, o corpo cru.
 *
 * O `Content-Disposition` não chega ao front (o api-gateway não o expõe por CORS e o
 * `apiFetch` só devolve o corpo): o nome segue o mesmo formato do backend.
 */
export async function baixarRelatorioLlm(
  path: string,
  prefixo: string,
  id: string,
  token: string | null,
  headers?: Record<string, string>,
): Promise<RelatorioLlm> {
  let blob: Blob;
  try {
    blob = await apiFetch<Blob>(path, { token, headers, responseType: 'blob' });
  } catch (erro) {
    if (erro instanceof ApiError && erro.status === 404) {
      throw new ApiError(404, problemDetail(erro, 404) ?? '');
    }
    throw erro;
  }
  const hoje = new Date().toLocaleDateString('sv-SE');
  return {
    filename: `${prefixo}-${hoje}-${id.slice(0, 8)}.md`,
    conteudo: await blob.text(),
  };
}
