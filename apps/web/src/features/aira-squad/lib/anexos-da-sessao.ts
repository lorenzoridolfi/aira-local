/**
 * O anexo da sessão (spec 2026-10-20-anexos §5.1 e §6): o estado que a sala mostra em
 * Arquivos → Anexos.
 *
 * O anexo da home sobe ao RAG antes da triagem (ANX-06) e vai à sessão pelo id
 * (`attachmentIds`); o que tem `documentId` chega aos agentes em qualquer formato. Sem ele
 * (sessão antiga, lista do servidor), vale a régua antiga: só .md e .txt chegavam, e o resto
 * (PDF, DOCX, pesquisa, espaço, acervo, entregável) fica na lista, apagado, para ninguém
 * achar que os agentes o leram.
 */
import { createContext } from "react";
import { trimHyphens } from "@/lib/slugify";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";

/** `chega`: está no catálogo da sessão. `fora`: formato ou tipo que os agentes ainda não
    leem. `recusado`: .md ou .txt que o motor não aceitou. */
export type EstadoDoAnexo = "chega" | "fora" | "recusado";

/** O anexo que chegou, como o detalhe da sessão o lista (`anexos`, §6). `ref` é o
    endereço no catálogo da sessão (`anexos/<arquivo>.md`). */
export interface AnexoDoMotor {
  ref: string;
  nome: string;
}

const LIDO_PELOS_AGENTES = /\.(md|txt)$/i;

export function lidoPelosAgentes(a: AttachmentRef): boolean {
  return a.kind === "file" && LIDO_PELOS_AGENTES.test(a.name);
}

/**
 * O anexo com `documentId` já está no RAG da sessão: chega, sem depender da lista nem do
 * formato. Com a lista do servidor (`doMotor`), ela é a verdade: o que está lá chegou, e o .md ou
 * .txt que não está foi recusado. Sem ela (sessão recém-criada, ou motor que ainda não
 * devolve a lista), o estado sai do formato e de o motor ter recusado o campo na criação.
 */
export function estadoDoAnexo(
  a: AttachmentRef,
  ctx: { recusados: boolean; doMotor: AnexoDoMotor[] | null },
): EstadoDoAnexo {
  if (a.kind === "file" && a.documentId) return "chega";
  const lido = lidoPelosAgentes(a);
  if (ctx.doMotor) {
    if (a.kind === "file" && ctx.doMotor.some((m) => m.nome === a.name)) return "chega";
    return lido ? "recusado" : "fora";
  }
  if (!lido) return "fora";
  return ctx.recusados ? "recusado" : "chega";
}

/** A lista do servidor como linhas da sala, para a sessão aberta do histórico. */
export function anexosDoServidor(doMotor: AnexoDoMotor[]): AttachmentRef[] {
  return doMotor.map((m) => ({ kind: "file", id: m.ref, name: m.nome, size: 0 }));
}

/* ── o anexo citado no entregável ─────────────────────────────────────────── */

/** A pasta em que o motor põe os anexos no catálogo da sessão (`v2/engine/anexos.py`): o
    agente cita `[fonte: anexos/<arquivo>.md]`. É encanamento do motor, para o anexo chegar
    pelo mesmo caminho dos documentos (aberto quando a tarefa pede, e contado na marca); na
    tela ele é sempre "anexo da sessão", nunca dossiê. */
export const PASTA_DOS_ANEXOS = "anexos";

export const eRefDeAnexo = (ref: string): boolean => ref.startsWith(`${PASTA_DOS_ANEXOS}/`);

/** O nome de arquivo que o motor dá a cada anexo, na ordem do envio: o nome sem acento, em
    minúsculas, sem `.md`/`.txt`, com hífen no lugar do resto, e `-2`, `-3` quando dois
    nomes dão o mesmo arquivo (`anexos._slug` e `anexos.monta`). */
export function refsDosAnexos(nomes: string[]): string[] {
  const vistos = new Map<string, number>();
  return nomes.map((nome) => {
    const ascii = nome
      .normalize("NFKD")
      .replace(/[^\x20-\x7E]/g, "")
      .trim()
      .toLowerCase()
      .replace(/\.(md|txt)$/, "");
    const base = trimHyphens(ascii.replace(/[^a-z0-9]+/g, "-")) || "anexo";
    const n = (vistos.get(base) ?? 0) + 1;
    vistos.set(base, n);
    return `${PASTA_DOS_ANEXOS}/${n === 1 ? base : `${base}-${n}`}.md`;
  });
}

/** O anexo que uma fonte do entregável cita: o nome que a pessoa deu e o texto, quando o
    arquivo ainda está neste navegador (a sessão aberta do histórico só tem o nome). */
export interface AnexoCitado {
  nome: string;
  texto: () => Promise<string | null>;
}

/** De `anexos/<arquivo>.md` ao anexo da sessão; `null` quando a ref não é de um anexo dela. */
export type AnexoDaRef = (ref: string) => AnexoCitado | null;

/** A sala oferece os anexos dela ao chip de fonte do entregável (`SquadSessionCanvas`).
    Sem a sala, o chip ainda reconhece o anexo pela pasta, só sem o nome e o texto. */
export const AnexoDaSessaoContext = createContext<AnexoDaRef | null>(null);

/** Acha o anexo de uma ref: pela lista do servidor quando ela existe (o endereço certo), e
    senão pela mesma regra de nome que o motor usa, sobre os .md e .txt que foram. */
export function anexoDaRef(
  ref: string,
  anexos: readonly AttachmentRef[],
  doMotor: readonly AnexoDoMotor[] | null,
): AnexoCitado | null {
  if (!eRefDeAnexo(ref)) return null;
  const arquivos = anexos.flatMap((a) => (a.kind === "file" ? [a] : []));
  let nome = doMotor?.find((m) => m.ref === ref)?.nome ?? arquivos.find((a) => a.id === ref)?.name;
  if (!nome) {
    const lidos = arquivos.filter(lidoPelosAgentes);
    const i = refsDosAnexos(lidos.map((a) => a.name)).indexOf(ref);
    nome = i >= 0 ? lidos[i].name : undefined;
  }
  if (!nome) return null;
  const arquivo = arquivos.find((a) => a.name === nome && a.file)?.file;
  return {
    nome,
    texto: async () => {
      if (!arquivo) return null;
      try {
        return await arquivo.text();
      } catch {
        return null;
      }
    },
  };
}
