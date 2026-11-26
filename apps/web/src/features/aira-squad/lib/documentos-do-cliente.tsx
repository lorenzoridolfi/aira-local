/**
 * Os documentos do cliente como o entregável os cita: `[fonte: cliente/<arquivo>.md]`.
 *
 * O documento do cliente mora no banco, não no disco do acervo, e o leitor de slice do motor
 * (`/squad/v2/knowledge/{dossie}/{arquivo}`) só lê o disco: o chip de fonte dizia que a fonte
 * não existia quando o agente a tinha lido. Aqui o chip o abre pela pasta do cliente
 * (`GET …/layer`), rota que já existe.
 *
 * O carregador chega ao chip por contexto, montado só na sala com cliente escolhido: o chip
 * vive em todo componente do entregável, e lá fora não há cliente nem token.
 */

import { createContext, useCallback, useRef, type ReactNode } from "react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import type { ClientLayerData, ClientLayerDoc, ClientLayerDossie } from "./use-client-layer";

const slug = (nome: string, padrao: string) =>
  nome
    .normalize("NFKD")
    .replace(/[^\x00-\x7f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || padrao;

/** O nome único na ordem em que chega: `base`, depois `base-2`, `base-3`. */
function contador() {
  const vistos = new Map<string, number>();
  return (base: string) => {
    const n = (vistos.get(base) ?? 0) + 1;
    vistos.set(base, n);
    return n === 1 ? base : `${base}-${n}`;
  };
}

/** O nome de arquivo de cada documento, como o motor o dá (`client_layer.monta` e `_slug`):
    sem acento, minúsculo, hífen no lugar do resto, e `-2`, `-3` em colisão, na ordem da
    pasta (a rota e a sessão ordenam igual, por nome). O documento de um dossiê fica sob a
    pasta dele (`<dossie>/<documento>.md`, spec 2026-10-20 §10.1), e a colisão de documentos
    conta dentro de cada dossiê. */
export function arquivosDosDocumentos(
  docs: ClientLayerDoc[],
  dossies: ClientLayerDossie[] = [],
): Map<string, ClientLayerDoc> {
  const pastaDoDossie = new Map<string, string>();
  const unicoDoDossie = contador();
  for (const d of dossies) pastaDoDossie.set(d.id, unicoDoDossie(slug(d.nome, "dossie")));
  const unicoNaPasta = new Map<string, (base: string) => string>();
  const mapa = new Map<string, ClientLayerDoc>();
  for (const doc of docs) {
    const pasta = (doc.dossie && pastaDoDossie.get(doc.dossie)) ?? "";
    if (!unicoNaPasta.has(pasta)) unicoNaPasta.set(pasta, contador());
    const arquivo = `${unicoNaPasta.get(pasta)!(slug(doc.nome, "documento"))}.md`;
    mapa.set(pasta ? `${pasta}/${arquivo}` : arquivo, doc);
  }
  return mapa;
}

export interface DocumentoAberto {
  titulo: string;
  markdown: string;
}

/** Abre `cliente/<arquivo>` (o que vem depois de `cliente/`, com o dossiê quando há). `null`:
    o documento saiu da pasta. */
export type AbrirDocumentoDoCliente = (arquivo: string) => Promise<DocumentoAberto | null>;

export const DocumentoDoClienteContext = createContext<AbrirDocumentoDoCliente | null>(null);

export function DocumentosDoClienteProvider({
  tenantId,
  children,
}: {
  tenantId: string;
  children: ReactNode;
}) {
  const { accessToken } = useAuth();
  // Uma leitura da pasta por entregável aberto; falhou, a próxima tenta de novo. Trocar
  // de cliente zera a leitura: a pasta é de um cliente só.
  const pasta = useRef<Promise<Map<string, ClientLayerDoc>> | null>(null);
  const clienteDaPasta = useRef(tenantId);
  if (clienteDaPasta.current !== tenantId) {
    clienteDaPasta.current = tenantId;
    pasta.current = null;
  }
  const abrir = useCallback<AbrirDocumentoDoCliente>(
    async (arquivo) => {
      pasta.current ??= apiFetch<ClientLayerData>(
        `/squad/clients/${encodeURIComponent(tenantId)}/layer`,
        { token: accessToken },
      ).then((data) => arquivosDosDocumentos(data.documentos ?? [], data.dossies ?? []));
      try {
        const doc = (await pasta.current).get(arquivo);
        return doc ? { titulo: doc.nome, markdown: doc.corpoMd } : null;
      } catch (e) {
        pasta.current = null;
        throw e;
      }
    },
    [tenantId, accessToken],
  );
  return <DocumentoDoClienteContext.Provider value={abrir}>{children}</DocumentoDoClienteContext.Provider>;
}
