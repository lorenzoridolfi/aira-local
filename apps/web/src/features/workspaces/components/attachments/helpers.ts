import type { AttachmentRef, SquadDeliverable } from "./types";
import { attachmentLabel } from "./types";
import type { UploadedSource } from "../../hooks/use-knowledge-uploads";

/** "01-explorar-o-desafio.md" → "01 explorar o desafio" (label legível). */
function prettyFile(file: string): string {
  return file.replace(/\.[^.]+$/, "").replaceAll(/[-_]+/g, " ").trim();
}

export function qualiRef(
  id: string,
  title: string,
): Extract<AttachmentRef, { kind: "quali" }> {
  return { kind: "quali", id, title };
}

export function spaceRef(
  id: string,
  name: string,
): Extract<AttachmentRef, { kind: "space" }> {
  return { kind: "space", id, name };
}

export function deliverableArtifactRef(
  d: SquadDeliverable,
  folder: string | null,
  file: string,
): Extract<AttachmentRef, { kind: "deliverable-artifact" }> {
  return {
    kind: "deliverable-artifact",
    // folder=null (arquivo solto, ex.: entregável final) → id sem o segmento de pasta.
    id: folder === null ? `${d.id}::${file}` : `${d.id}::${folder}::${file}`,
    deliveryId: d.id,
    deliveryName: d.name,
    folder,
    file,
    label: prettyFile(file),
  };
}

/** Anexo "item criado" vira uma fonte mock já indexada na base do espaço. */
export function refToUploadedSource(ref: AttachmentRef): UploadedSource {
  return {
    id: ref.id,
    title: attachmentLabel(ref),
    type: "file",
    size: "—",
    isActive: true,
    indexingStatus: "INDEXED",
  };
}

/** Itens GERADOS pela sessão (entregável final + fases de processo), prontos
 *  pra enviar a um espaço. NÃO inclui anexos de contexto da interação. */
export function collectGeneratedItems(
  sessionName: string,
  phases: { phase_id: string; name: string; primitive: string }[],
  hasDeliverable: boolean,
): AttachmentRef[] {
  const refs: AttachmentRef[] = [];
  if (hasDeliverable) {
    refs.push({
      kind: "deliverable-artifact",
      id: `gen::final`,
      deliveryId: "session",
      deliveryName: sessionName,
      folder: "Entregável final",
      file: `${sessionName}.html`,
      label: "Entregável final",
    });
  }
  for (const p of phases) {
    refs.push({
      kind: "deliverable-artifact",
      id: `gen::${p.phase_id}`,
      deliveryId: "session",
      deliveryName: sessionName,
      folder: "Fases do processo",
      file: `${p.phase_id}.md`,
      label: p.name,
    });
  }
  return refs;
}
