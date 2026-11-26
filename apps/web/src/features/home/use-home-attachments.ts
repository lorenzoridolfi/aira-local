/**
 * Anexos da home no RAG do cliente (spec `home-anexos-resumo-no-desafio`, design §5).
 *
 * Cada `AttachmentRef` de arquivo vira um upload (fila com no máximo 3 simultâneos) e,
 * aceito o envio, um acompanhamento por SSE até o terminal. O estado fica por `ref.id`.
 *
 * - Só `kind: "file"` com `File` entra; os outros tipos ficam fora (não sobem nem bloqueiam).
 * - Duplicata (nome+tamanho+`lastModified`) é ignorada (ANX-20); passando de 20, o excesso
 *   é recusado com `notice`.
 * - `remove` cancela o upload ou fecha o SSE (ANX-17); o unmount cancela tudo.
 * - 503 → `unavailable` e `attachDisabledReason` (ANX-15).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  failureMessage,
  followAttachment,
  uploadAttachment,
  type AttachmentTerminal,
} from "@/features/aira-squad/lib/rag-attachments";
import type { AttachmentRef, ChipStatus } from "@/features/workspaces/components/attachments/types";

const MAX_CONCURRENT_UPLOADS = 3;
const MAX_ATTACHMENTS = 20;
const BLOCK_REASON = "Aguarde os anexos terminarem de processar";

export interface HomeAttachmentsAuth {
  token: string | null;
  customerId?: string | null;
}

interface Item {
  refId: string;
  status: ChipStatus;
  documentId?: string;
}

type FileRef = Extract<AttachmentRef, { kind: "file" }> & { file: File };

function dedupeKey(file: File): string {
  return `${file.name}\u0000${file.size}\u0000${file.lastModified}`;
}

function terminalStatus(terminal: AttachmentTerminal): ChipStatus {
  if (terminal.kind === "failed") return { kind: "failed", message: failureMessage(terminal.code) };
  return { kind: terminal.kind };
}

function isPending(status: ChipStatus): boolean {
  return status.kind === "uploading" || status.kind === "processing";
}

function isReady(status: ChipStatus): boolean {
  return status.kind === "ready" || status.kind === "ready_without_summary";
}

export function useHomeAttachments(auth: HomeAttachmentsAuth) {
  // Ordem de anexo; `readyIds` sai nela.
  const [items, setItems] = useState<Item[]>([]);
  const [notice, setNotice] = useState<string | undefined>();
  const [attachDisabledReason, setAttachDisabledReason] = useState<string | undefined>();

  // Estado síncrono da fila: `add` pode ser chamado duas vezes antes de um render.
  const authRef = useRef(auth);
  authRef.current = auth;
  const keysRef = useRef(new Map<string, string>()); // refId → chave de dedupe
  const queueRef = useRef<FileRef[]>([]);
  const activeRef = useRef(0);
  const uploadsRef = useRef(new Map<string, AbortController>());
  const followsRef = useRef(new Map<string, { close: () => void }>());

  const patch = useCallback((refId: string, change: Partial<Item>) => {
    setItems((prev) => prev.map((it) => (it.refId === refId ? { ...it, ...change } : it)));
  }, []);

  const follow = useCallback(
    (refId: string, documentId: string) => {
      const { token, customerId } = authRef.current;
      const handle = followAttachment(
        documentId,
        {
          onStage: (stage) => patch(refId, { status: { kind: "processing", stage } }),
          onTerminal: (terminal) => {
            followsRef.current.delete(refId);
            patch(refId, { status: terminalStatus(terminal) });
          },
          onLost: () => {
            followsRef.current.delete(refId);
            patch(refId, { status: { kind: "failed", message: failureMessage("timeout") } });
          },
        },
        { token, customerId },
      );
      // O terminal pode ter chegado de forma síncrona; só guarda quem ainda está aberto.
      if (keysRef.current.has(refId)) followsRef.current.set(refId, handle);
    },
    [patch],
  );

  const pump = useCallback(() => {
    while (activeRef.current < MAX_CONCURRENT_UPLOADS && queueRef.current.length > 0) {
      const ref = queueRef.current.shift()!;
      const controller = new AbortController();
      uploadsRef.current.set(ref.id, controller);
      activeRef.current += 1;
      const { token, customerId } = authRef.current;
      uploadAttachment(ref.file, {
        token,
        customerId,
        signal: controller.signal,
        onProgress: (pct) => patch(ref.id, { status: { kind: "uploading", pct } }),
      })
        .then((outcome) => {
          if (controller.signal.aborted) return;
          if (outcome.ok === true) {
            patch(ref.id, { documentId: outcome.id, status: { kind: "processing", stage: "stored" } });
            follow(ref.id, outcome.id);
          } else if (outcome.reason === "unavailable") {
            setAttachDisabledReason(outcome.message);
            patch(ref.id, { status: { kind: "unavailable", message: outcome.message } });
          } else {
            patch(ref.id, { status: { kind: "failed", message: outcome.message } });
          }
        })
        // Só o cancelamento rejeita (contrato do `uploadAttachment`): o chip já saiu.
        .catch(() => undefined)
        .finally(() => {
          uploadsRef.current.delete(ref.id);
          activeRef.current -= 1;
          pump();
        });
    }
  }, [follow, patch]);

  const add = useCallback(
    (refs: AttachmentRef[]) => {
      const taken = new Set(keysRef.current.values());
      const accepted: FileRef[] = [];
      let refused = 0;
      for (const ref of refs) {
        if (ref.kind !== "file" || !ref.file) continue;
        const key = dedupeKey(ref.file);
        if (taken.has(key) || keysRef.current.has(ref.id)) continue;
        if (keysRef.current.size >= MAX_ATTACHMENTS) {
          refused += 1;
          continue;
        }
        taken.add(key);
        keysRef.current.set(ref.id, key);
        accepted.push(ref as FileRef);
      }
      setNotice(
        refused > 0
          ? `Máximo de ${MAX_ATTACHMENTS} anexos: ${refused} arquivo(s) ficaram de fora`
          : undefined,
      );
      if (accepted.length === 0) return;
      setItems((prev) => [
        ...prev,
        ...accepted.map((ref) => ({ refId: ref.id, status: { kind: "uploading", pct: 0 } as ChipStatus })),
      ]);
      queueRef.current.push(...accepted);
      pump();
    },
    [pump],
  );

  const remove = useCallback((refId: string) => {
    if (!keysRef.current.delete(refId)) return;
    queueRef.current = queueRef.current.filter((ref) => ref.id !== refId);
    uploadsRef.current.get(refId)?.abort();
    followsRef.current.get(refId)?.close();
    followsRef.current.delete(refId);
    setItems((prev) => prev.filter((it) => it.refId !== refId));
  }, []);

  // Sair da home cancela tudo o que está em curso.
  useEffect(() => {
    const keys = keysRef.current;
    const uploads = uploadsRef.current;
    const follows = followsRef.current;
    return () => {
      keys.clear();
      queueRef.current = [];
      uploads.forEach((controller) => controller.abort());
      follows.forEach((handle) => handle.close());
      follows.clear();
    };
  }, []);

  return useMemo(() => {
    const statusById: Record<string, ChipStatus> = {};
    const documentIdByRef: Record<string, string> = {};
    const readyIds: string[] = [];
    for (const it of items) {
      statusById[it.refId] = it.status;
      if (it.documentId) documentIdByRef[it.refId] = it.documentId;
      if (it.documentId && isReady(it.status)) readyIds.push(it.documentId);
    }
    const blocking = items.some((it) => isPending(it.status));
    return {
      add,
      remove,
      statusById,
      documentIdByRef,
      readyIds,
      blocking,
      blockReason: blocking ? BLOCK_REASON : undefined,
      notice,
      attachDisabledReason,
    };
  }, [items, notice, attachDisabledReason, add, remove]);
}
