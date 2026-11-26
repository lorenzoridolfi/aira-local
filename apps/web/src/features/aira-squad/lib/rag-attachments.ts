/**
 * Anexos da home no RAG do cliente (spec `home-anexos-resumo-no-desafio`, design §3.7 e §5).
 *
 * - `uploadAttachment`: manda os bytes crus (`application/octet-stream`, nome em
 *   `?filename=`). Multipart pelo gateway chega vazio, por isso o corpo é o arquivo.
 * - `followAttachment`: acompanha o processamento por SSE (`stage` → `ready` |
 *   `ready_without_summary` | `failed`). Se o stream cair, reconecta com ticket novo
 *   (1 s, 2 s, 4 s); esgotadas as 3 reconexões, um GET do documento define o estado.
 * - `failureMessage`: o ÚNICO mapa de `failure_code` para texto do usuário. Nenhum texto
 *   cita modelo ou provedor (ANX-16).
 */

import { apiFetch } from "@/lib/api";
import { requestSingleFlightRefresh } from "@/lib/auth-session";
import { API_BASE } from "@/lib/env";
import { xhrUpload } from "@/lib/xhr-upload";
import type { AttachmentStage } from "@/features/workspaces/components/attachments/types";
import { tenantHeaders } from "./squad-engine";

const RAG_PATH = "/squad/v1/rag";

/** Token e cliente selecionado: o mesmo par das outras chamadas do squad. */
export interface AttachmentAuth {
  token: string | null;
  customerId?: string | null;
}

// ── Textos de falha ────────────────────────────────────────────────────────────

const GENERIC_FAILURE = "não foi possível processar agora";

const FAILURE_TEXT = {
  no_text: "não encontramos texto legível (PDF escaneado?)",
  too_large: "arquivo grande demais",
  unsupported: "formato não aceito (use PDF, DOCX, MD ou TXT)",
  // SPEC_DEVIATION: `unreadable` não está na tabela do design §5.
  // Reason: o `FailureCode` do squad (`dossiers/domain/document.py`) o tem; sem texto
  // próprio ele cairia no genérico, que sugere tentar de novo um arquivo que não abre.
  unreadable: "não conseguimos ler o arquivo",
  storage: GENERIC_FAILURE,
  internal: GENERIC_FAILURE,
  no_disk: GENERIC_FAILURE,
  timeout: "o processamento demorou demais",
} as const;

export type AttachmentFailureCode = keyof typeof FAILURE_TEXT;

/** Todos os códigos com texto próprio (o teste confere cada um). */
export const FAILURE_CODES = Object.keys(FAILURE_TEXT) as AttachmentFailureCode[];

/** Texto do usuário para um `failure_code`; código desconhecido → o genérico. */
export function failureMessage(code: string | null | undefined): string {
  return (code && FAILURE_TEXT[code as AttachmentFailureCode]) || GENERIC_FAILURE;
}

// ── Envio ──────────────────────────────────────────────────────────────────────

export type UploadFailure = "unsupported" | "too_large" | "unavailable" | "needs_customer" | "error";

export type UploadOutcome =
  | { ok: true; id: string }
  | { ok: false; reason: UploadFailure; message: string };

const UPLOAD_FAILURE_TEXT: Record<UploadFailure, string> = {
  unsupported: FAILURE_TEXT.unsupported,
  too_large: FAILURE_TEXT.too_large,
  unavailable: "anexos indisponíveis no momento",
  needs_customer: "escolha um cliente antes de anexar",
  error: GENERIC_FAILURE,
};

/** 415/413 do tipo e do tamanho; 503 = squad sem bucket; 400 = mjv sem cliente
    (`require_customer`). O resto (rede, 5xx, 422 de arquivo vazio) é genérico. */
function uploadFailure(status: number): UploadFailure {
  switch (status) {
    case 415:
      return "unsupported";
    case 413:
      return "too_large";
    case 503:
      return "unavailable";
    case 400:
      return "needs_customer";
    default:
      return "error";
  }
}

/**
 * Envia o arquivo. Qualquer resposta vira `UploadOutcome`; só o cancelamento pelo
 * `signal` rejeita, com `AbortError` (o contrato do `xhrUpload`).
 */
export async function uploadAttachment(
  file: File,
  options: AttachmentAuth & { onProgress?: (pct: number) => void; signal?: AbortSignal },
): Promise<UploadOutcome> {
  const { token, customerId, onProgress, signal } = options;
  const send = (bearer: string | null) =>
    xhrUpload(
      `${API_BASE}${RAG_PATH}/attachments?filename=${encodeURIComponent(file.name)}`,
      file,
      {
        headers: {
          "Content-Type": "application/octet-stream",
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          ...tenantHeaders(customerId),
        },
        onProgress,
        signal,
      },
    );
  let { status, json } = await send(token);
  // O XHR não passa pelo `apiFetch`: o token vencido (15 min) daria 401 no gateway. Mesma
  // regra do `apiFetch` — UM refresh e UM reenvio.
  if (status === 401 && token) {
    const renewed = await requestSingleFlightRefresh();
    if (renewed) ({ status, json } = await send(renewed));
  }
  const id = (json as { id?: unknown } | null)?.id;
  if (status >= 200 && status < 300 && typeof id === "string") return { ok: true, id };
  const reason = uploadFailure(status);
  return { ok: false, reason, message: UPLOAD_FAILURE_TEXT[reason] };
}

// ── Estado ─────────────────────────────────────────────────────────────────────

export interface AttachmentTicket {
  ticket: string;
  expires_in: number;
}

/** O ticket do SSE (POST autenticado): o EventSource nativo não manda Authorization. */
export function fetchAttachmentTicket(id: string, auth: AttachmentAuth): Promise<AttachmentTicket> {
  return apiFetch<AttachmentTicket>(`${RAG_PATH}/attachments/${id}/events/ticket`, {
    method: "POST",
    token: auth.token,
    headers: tenantHeaders(auth.customerId),
  });
}

/** `GET /squad/v1/rag/documents/{id}`: só os campos que o acompanhamento lê. */
export interface AttachmentDocument {
  id: string;
  status: "PENDING" | "READY" | "FAILED";
  stage: AttachmentStage | null;
  summary_status: "PENDING" | "READY" | "FAILED" | null;
  failure_code: string | null;
}

export function getAttachment(id: string, auth: AttachmentAuth): Promise<AttachmentDocument> {
  return apiFetch<AttachmentDocument>(`${RAG_PATH}/documents/${id}`, {
    token: auth.token,
    headers: tenantHeaders(auth.customerId),
  });
}

export type AttachmentTerminal =
  | { kind: "ready" }
  | { kind: "ready_without_summary" }
  | { kind: "failed"; code: string };

/** O mesmo terminal do SSE, a partir do documento; `null` enquanto PENDING. */
export function documentTerminal(doc: AttachmentDocument): AttachmentTerminal | null {
  if (doc.status === "FAILED") return { kind: "failed", code: doc.failure_code ?? "internal" };
  if (doc.status === "READY") {
    return doc.summary_status === "READY" ? { kind: "ready" } : { kind: "ready_without_summary" };
  }
  return null;
}

export interface FollowHandlers {
  onStage?: (stage: AttachmentStage) => void;
  /** Chega uma vez; depois dele o acompanhamento está encerrado. */
  onTerminal?: (terminal: AttachmentTerminal) => void;
  /** O stream caiu de vez e o GET não trouxe um estado final (ainda PENDING ou o
      próprio GET falhou). Chega uma vez; quem chama decide o que mostrar. */
  onLost?: () => void;
}

/** Esperas antes de cada reconexão; o tamanho é o máximo de reconexões. */
const RECONNECT_DELAYS_MS = [1000, 2000, 4000];

function parseData<T>(ev: Event): T | null {
  try {
    return JSON.parse((ev as MessageEvent).data) as T;
  } catch {
    return null;
  }
}

/**
 * Acompanha o processamento do anexo. O handle volta de imediato; o EventSource nasce
 * quando o ticket resolve, e um `close()` antes disso impede a abertura.
 *
 * Cada evento recebido zera a contagem de quedas: o limite é de quedas seguidas.
 */
export function followAttachment(
  id: string,
  handlers: FollowHandlers,
  auth: AttachmentAuth,
): { close: () => void } {
  let es: EventSource | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  let drops = 0;

  const close = () => {
    if (closed) return;
    closed = true;
    if (timer) clearTimeout(timer);
    es?.close();
  };

  const finish = (terminal: AttachmentTerminal) => {
    if (closed) return;
    close();
    handlers.onTerminal?.(terminal);
  };

  const settleByDocument = async () => {
    try {
      const doc = await getAttachment(id, auth);
      if (closed) return;
      const terminal = documentTerminal(doc);
      if (terminal) return finish(terminal);
      if (doc.stage) handlers.onStage?.(doc.stage);
    } catch {
      if (closed) return;
    }
    close();
    handlers.onLost?.();
  };

  const dropped = () => {
    if (closed) return;
    es?.close();
    es = null;
    if (drops >= RECONNECT_DELAYS_MS.length) {
      void settleByDocument();
      return;
    }
    timer = setTimeout(open, RECONNECT_DELAYS_MS[drops]);
    drops += 1;
  };

  function open() {
    timer = null;
    fetchAttachmentTicket(id, auth)
      .then(({ ticket }) => {
        if (closed) return;
        const source = new EventSource(
          `${API_BASE}${RAG_PATH}/attachments/${id}/events?ticket=${encodeURIComponent(ticket)}`,
        );
        es = source;
        source.addEventListener("stage", (ev) => {
          drops = 0;
          const stage = parseData<{ stage?: AttachmentStage }>(ev)?.stage;
          if (stage) handlers.onStage?.(stage);
        });
        source.addEventListener("ready", () => finish({ kind: "ready" }));
        source.addEventListener("ready_without_summary", () => finish({ kind: "ready_without_summary" }));
        source.addEventListener("failed", (ev) => {
          finish({ kind: "failed", code: parseData<{ code?: string }>(ev)?.code ?? "internal" });
        });
        // O EventSource nativo reconectaria sozinho com o ticket já gasto: fechamos e
        // reabrimos com ticket novo.
        source.onerror = () => {
          if (es === source) dropped();
        };
      })
      // Falha no mint (rede, 401) conta como uma queda.
      .catch(dropped);
  }

  open();
  return { close };
}
