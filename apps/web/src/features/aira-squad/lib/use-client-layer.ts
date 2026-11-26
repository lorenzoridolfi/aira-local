/**
 * O contexto do cliente no front: uma camada (a do cliente, a do squad para aquele
 * cliente, ou a de um agente para aquele cliente) lida e escrita pela API
 * (`/squad/clients/{tenant}/layer/*`), mais o resumo da aba e o preview de "Como o
 * agente vê".
 *
 * Estado de banco, como a audiência: nada entra na loja do estúdio, e é isso que
 * deixa o mjv-member usar a aba sem o `StudioProvider`. Só a MJV chama (a API recusa
 * o resto). Specs `2026-09-22-personalizacao-do-cliente-design.md` §4 e
 * `2026-10-19-contexto-do-cliente-design.md` §4.
 *
 * O acervo do cliente (spec `2026-10-20-dossies-do-cliente-design.md` §4): os documentos
 * do acervo que os squads dele leem e o complemento que ele escreve para cada um. O
 * acervo aqui só se lê; o complemento é do cliente.
 *
 * Toda escrita que dá certo avisa num toast curto, e a que falha diz o que falhou com o
 * `detail` que a API mandou: a aba do cliente não tem outro retorno, porque o editor só
 * desabilita o Salvar.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import useFetch from "@/hooks/use-fetch";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";

export interface ClientLayerFonte {
  localizador: string;
  tipo: string;
  capturado_em?: string;
}

export interface ClientLayerDoc {
  id: string;
  kind: "diretrizes" | "documento" | "complemento";
  nome: string;
  descricao: string;
  corpoMd: string;
  origem: "texto" | "link" | "arquivo";
  fonte: ClientLayerFonte | null;
  /** Só no complemento: a ref do documento do acervo que ele complementa. */
  complementa?: string;
  /** Só no documento da camada do cliente: o dossiê dele (spec 2026-10-20 §10.1).
      `null` ou ausente é o documento de antes dos dossiês. */
  dossie?: string | null;
  atualizadoEm: string;
}

/** Um dossiê do cliente: a pasta que agrupa os documentos dele. Agrupa, não roteia: todo
    agente dos squads do cliente pode abrir os documentos de qualquer um. */
export interface ClientLayerDossie {
  id: string;
  nome: string;
  atualizadoEm: string;
}

/** Um documento do acervo que algum agente dos squads do cliente lê (`GET …/layer/acervo`).
    `leitores` vazio é complemento que não chega a ninguém. */
export interface DocumentoDoAcervo {
  ref: string;
  dossie: string;
  arquivo: string;
  purpose: string;
  leitores: { slug: string; nome: string }[];
  complemento: boolean;
}

/** O documento do acervo aberto (`GET …/layer/acervo/{dossie}/{arquivo}`): o texto inteiro
    (`null` quando saiu do acervo), o complemento salvo e o bloco que o agente recebe logo
    depois do texto. */
export interface DetalheDoAcervo {
  ref: string;
  dossie: string;
  arquivo: string;
  markdown: string | null;
  complemento: ClientLayerDoc | null;
  blocoDoAgente: string;
}

/** A política de busca na web do cliente (spec 2026-10-19 §10.4.4): o ponto de partida
    dos squads novos dele (`useCreateSquad` copia para `webByDefault` e `sourcePolicy`),
    sem herança depois. Só a camada do cliente a tem. */
export interface ClientBuscaWeb {
  /** As fases novas dos squads novos nascem buscando na web. */
  web: boolean;
  /** Os sites permitidos (hosts); vazio = qualquer site. */
  dominios: string[];
  /** Cada fonte da web cita a URL no entregável. */
  citarUrl: boolean;
}

export interface ClientLayerData {
  diretrizes: ClientLayerDoc | null;
  documentos: ClientLayerDoc[];
  /** Só a camada do cliente tem dossiês; a do squad e a do agente, nunca. */
  dossies: ClientLayerDossie[];
  /** Só a camada do cliente; `null` antes da primeira gravação. Opcional porque a API
      de antes não a manda e os dublês dos testes montam a camada sem ela. */
  buscaWeb?: ClientBuscaWeb | null;
}

export interface NovoDocumento {
  nome: string;
  descricao?: string;
  corpoMd: string;
  origem: "texto" | "arquivo";
  arquivo?: string;
  dossie?: string;
}

/** O que se edita num documento: os campos e, na camada do cliente, o dossiê em que ele
    mora (`null` tira de qualquer dossiê). */
export type PatchDoDocumento = Partial<Pick<ClientLayerDoc, "nome" | "descricao" | "corpoMd">> & {
  dossie?: string | null;
};

export interface ClientLayer {
  data: ClientLayerData;
  loading: boolean;
  /** A leitura da camada falhou: a tela diz que falhou, nunca mostra um editor vazio
      que, salvo, apagaria o que existe. */
  error: string | null;
  /** A camada de um agente só tem diretrizes: criar documento e capturar link não
      se oferecem (a API também os recusa). */
  agentOnly: boolean;
  salvarDiretrizes: (corpoMd: string) => Promise<boolean>;
  /** A política de busca na web do cliente; só faz sentido na camada do cliente.
      Opcional no tipo porque os dublês dos testes das outras telas montam a camada
      sem ele; o hook real sempre o dá. */
  salvarBuscaWeb?: (politica: ClientBuscaWeb) => Promise<boolean>;
  criarDocumento: (doc: NovoDocumento) => Promise<ClientLayerDoc | null>;
  capturarLink: (url: string, dossie?: string) => Promise<ClientLayerDoc | null>;
  editarDocumento: (id: string, patch: PatchDoDocumento) => Promise<boolean>;
  atualizarLink: (id: string) => Promise<boolean>;
  apagarDocumento: (id: string) => Promise<boolean>;
  criarDossie: (nome: string) => Promise<ClientLayerDossie | null>;
  renomearDossie: (id: string, nome: string) => Promise<boolean>;
  /** Apaga o dossiê e os documentos dele. */
  apagarDossie: (id: string) => Promise<boolean>;
}

export interface ClientLayerCamada {
  squadSlug?: string | null;
  agentSlug?: string | null;
}

/** O resumo da aba do cliente (`GET …/layer/resumo`): o que a coluna mostra. */
export interface ClientLayerResumo {
  diretrizes: boolean;
  documentos: number;
  squads: { slug: string; nome: string; diretrizes: boolean; documentos: number }[];
  agentes: { slug: string; nome: string; papel: string; squads: string[]; diretrizes: boolean }[];
}

/** "Como o agente vê" (`GET …/layer/preview`): o system que o leitor recebe e o
    catálogo de documentos do cliente. O formato é do motor; aqui só se mostra. */
export interface ClientLayerPreview {
  system: string;
  catalogo: { ref: string; purpose: string }[];
}

const VAZIA: ClientLayerData = { diretrizes: null, documentos: [], dossies: [], buscaWeb: null };
/* A API de antes dos dossiês não manda `dossies`, e a de antes da busca na web não
   manda `buscaWeb`. */
const asLayer = (res: ClientLayerData) => ({ ...res, dossies: res.dossies ?? [], buscaWeb: res.buscaWeb ?? null });
const asResumo = (res: ClientLayerResumo) => res;
const asAcervo = (res: { documentos: DocumentoDoAcervo[] }) => res.documentos;
const asDetalhe = (res: DetalheDoAcervo) => res;

/** `?squad=` ou `?agent=`, nunca os dois: a API recusa, e aqui o erro é de quem monta. */
function queryDaCamada({ squadSlug, agentSlug }: ClientLayerCamada): string {
  if (squadSlug && agentSlug) {
    throw new Error("A camada é do squad ou do agente, nunca dos dois.");
  }
  if (squadSlug) return `?squad=${encodeURIComponent(squadSlug)}`;
  if (agentSlug) return `?agent=${encodeURIComponent(agentSlug)}`;
  return "";
}

function baseDoCliente(tenantId: string | null): string | null {
  return tenantId ? `/squad/clients/${encodeURIComponent(tenantId)}/layer` : null;
}

/** A mensagem que a API manda nos 422 (captura recusada, diretrizes longas, nome de dossiê
    repetido) é escrita para quem usa a tela e vem como `{"detail": "…"}`: o toast mostra
    só a frase. O resto (rede, 500) fica sem descrição, porque o corpo cru não ajuda. */
export function detalheDoErro(err: unknown): string | undefined {
  if (!(err instanceof Error) || !err.message) return undefined;
  const texto = err.message.trim();
  if (!texto.startsWith("{")) return texto.length <= 160 ? texto : undefined;
  try {
    const corpo = JSON.parse(texto) as { detail?: unknown };
    if (typeof corpo.detail === "string") return corpo.detail;
    if (Array.isArray(corpo.detail)) {
      const msgs = corpo.detail
        .map((d) => (d && typeof d === "object" && "msg" in d ? String((d as { msg: unknown }).msg) : ""))
        .filter(Boolean);
      return msgs.length ? msgs.join(" ") : undefined;
    }
  } catch {
    /* corpo que não é JSON: sem descrição */
  }
  return undefined;
}

/** `tenantId = null` não busca nada (sem cliente escolhido não há de quem seja a camada). */
export function useClientLayer(tenantId: string | null, camada: ClientLayerCamada = {}): ClientLayer {
  const { accessToken } = useAuth();
  const [nonce, setNonce] = useState(0);
  const base = baseDoCliente(tenantId);
  const query = queryDaCamada(camada);
  const agentOnly = !!camada.agentSlug;
  const res = useFetch<ClientLayerData, ClientLayerData>(base ? `${base}${query}` : null, asLayer, nonce);
  const recarrega = useCallback(() => setNonce((n) => n + 1), []);

  const chama = useCallback(
    async <T>(path: string, init: RequestInit, erro: string, ok?: string): Promise<T | null> => {
      if (!base) return null;
      try {
        const out = (await apiFetch(`${base}${path}`, { ...init, token: accessToken })) as T;
        recarrega();
        if (ok) toast.success(ok);
        return out ?? (true as T);
      } catch (err) {
        toast.error(erro, { description: detalheDoErro(err) });
        return null;
      }
    },
    [base, accessToken, recarrega],
  );

  return useMemo<ClientLayer>(
    () => ({
      data: res.data ?? VAZIA,
      loading: res.loading,
      error: res.error ?? null,
      agentOnly,
      salvarDiretrizes: async (corpoMd) =>
        (await chama(
          `/diretrizes${query}`,
          { method: "PUT", body: JSON.stringify({ corpoMd }) },
          "Não foi possível salvar as diretrizes. Tente novamente.",
          "Diretrizes salvas",
        )) !== null,
      salvarBuscaWeb: async (politica) =>
        (await chama(
          "/busca-web",
          { method: "PUT", body: JSON.stringify(politica) },
          "Não foi possível salvar a busca na web. Tente novamente.",
          "Busca na web salva",
        )) !== null,
      criarDocumento: (doc) =>
        chama<ClientLayerDoc>(
          `/docs${query}`,
          { method: "POST", body: JSON.stringify(doc) },
          "Não foi possível criar o documento. Tente novamente.",
          "Documento criado",
        ),
      capturarLink: (url, dossie) =>
        chama<ClientLayerDoc>(
          `/docs/link${query}`,
          { method: "POST", body: JSON.stringify(dossie ? { url, dossie } : { url }) },
          "Não foi possível capturar o link.",
          "Página capturada",
        ),
      editarDocumento: async (id, patch) =>
        (await chama(
          `/docs/${encodeURIComponent(id)}`,
          { method: "PUT", body: JSON.stringify(patch) },
          "Não foi possível salvar o documento. Tente novamente.",
          "dossie" in patch && Object.keys(patch).length === 1 ? "Documento movido" : "Documento salvo",
        )) !== null,
      atualizarLink: async (id) =>
        (await chama(
          `/docs/${encodeURIComponent(id)}/refresh`,
          { method: "POST" },
          "Não foi possível atualizar o link.",
          "Página lida de novo",
        )) !== null,
      apagarDocumento: async (id) =>
        (await chama(
          `/docs/${encodeURIComponent(id)}`,
          { method: "DELETE" },
          "Não foi possível excluir o documento. Tente novamente.",
          "Documento excluído",
        )) !== null,
      criarDossie: (nome) =>
        chama<ClientLayerDossie>(
          "/dossies",
          { method: "POST", body: JSON.stringify({ nome }) },
          "Não foi possível criar o dossiê.",
          "Dossiê criado",
        ),
      renomearDossie: async (id, nome) =>
        (await chama(
          `/dossies/${encodeURIComponent(id)}`,
          { method: "PUT", body: JSON.stringify({ nome }) },
          "Não foi possível renomear o dossiê.",
          "Dossiê renomeado",
        )) !== null,
      apagarDossie: async (id) =>
        (await chama(
          `/dossies/${encodeURIComponent(id)}`,
          { method: "DELETE" },
          "Não foi possível excluir o dossiê. Tente novamente.",
          "Dossiê excluído",
        )) !== null,
    }),
    [res.data, res.loading, res.error, chama, query, agentOnly],
  );
}

/** O resumo da aba (squads que o cliente roda, agentes e contagens). `recarregar`
    depois de salvar, para as contagens da coluna acompanharem. */
export function useClientLayerResumo(tenantId: string | null): {
  data: ClientLayerResumo | null;
  loading: boolean;
  recarregar: () => void;
} {
  const [nonce, setNonce] = useState(0);
  const base = baseDoCliente(tenantId);
  const res = useFetch<ClientLayerResumo, ClientLayerResumo>(
    base ? `${base}/resumo` : null, asResumo, nonce,
  );
  const recarregar = useCallback(() => setNonce((n) => n + 1), []);
  return useMemo(
    () => ({ data: res.data, loading: res.loading, recarregar }),
    [res.data, res.loading, recarregar],
  );
}

/** Os documentos do acervo que os squads do cliente leem. `recarregar` depois de gravar
    um complemento, para a contagem da coluna acompanhar. */
export function useClientLayerAcervo(tenantId: string | null): {
  data: DocumentoDoAcervo[] | null;
  loading: boolean;
  /** A leitura falhou: a tela diz que falhou, nunca que o acervo está vazio. */
  error: string | null;
  recarregar: () => void;
} {
  const [nonce, setNonce] = useState(0);
  const base = baseDoCliente(tenantId);
  const res = useFetch<DocumentoDoAcervo[], { documentos: DocumentoDoAcervo[] }>(
    base ? `${base}/acervo` : null, asAcervo, nonce,
  );
  const recarregar = useCallback(() => setNonce((n) => n + 1), []);
  return useMemo(
    () => ({ data: res.data, loading: res.loading, error: res.error ?? null, recarregar }),
    [res.data, res.loading, res.error, recarregar],
  );
}

/** Um documento do acervo, com o complemento do cliente. `ref = null` não busca nada.
    `onGravou` é avisado depois de gravar ou apagar o complemento. */
export function useDocumentoDoAcervo(
  tenantId: string | null,
  ref: string | null,
  onGravou?: () => void,
): {
  data: DetalheDoAcervo | null;
  loading: boolean;
  error: string | null;
  salvarComplemento: (corpoMd: string) => Promise<boolean>;
  apagarComplemento: () => Promise<boolean>;
} {
  const { accessToken } = useAuth();
  const [nonce, setNonce] = useState(0);
  const base = baseDoCliente(tenantId);
  /* A ref já vem com a barra entre dossiê e arquivo; cada segmento vai codificado. */
  const url = base && ref ? `${base}/acervo/${ref.split("/").map(encodeURIComponent).join("/")}` : null;
  const res = useFetch<DetalheDoAcervo, DetalheDoAcervo>(url, asDetalhe, nonce);

  const chama = useCallback(
    async (init: RequestInit, erro: string, ok: string): Promise<boolean> => {
      if (!url) return false;
      try {
        await apiFetch(`${url}/complemento`, { ...init, token: accessToken });
        setNonce((n) => n + 1);
        onGravou?.();
        toast.success(ok);
        return true;
      } catch (err) {
        toast.error(erro, { description: detalheDoErro(err) });
        return false;
      }
    },
    [url, accessToken, onGravou],
  );

  return useMemo(
    () => ({
      data: res.data,
      loading: res.loading,
      error: res.error ?? null,
      salvarComplemento: (corpoMd) =>
        chama(
          { method: "PUT", body: JSON.stringify({ corpoMd }) },
          "Não foi possível salvar o complemento. Tente novamente.",
          "Complemento salvo",
        ),
      apagarComplemento: () =>
        chama(
          { method: "DELETE" },
          "Não foi possível excluir o complemento. Tente novamente.",
          "Complemento excluído",
        ),
    }),
    [res.data, res.loading, res.error, chama],
  );
}

/** O que a prévia devolve: carregando, falhou, ou o preview (que pode ser vazio). */
export interface PreviewDaCamada {
  data: ClientLayerPreview | null;
  loading: boolean;
  error: boolean;
}

/** "Como o agente vê", da camada salva. `nonce` muda a cada salvar; o preview é do
    que está gravado, nunca do rascunho. Fora do `useFetch` porque o nonce é o único
    gatilho e o resultado não tem o que mapear. Carregando e falha são estados próprios:
    os dois mostravam o texto de "sem diretrizes", que afirmava o que não se sabia. */
export function useClientLayerPreview(
  tenantId: string | null,
  camada: ClientLayerCamada,
  nonce: number,
): PreviewDaCamada {
  const { accessToken } = useAuth();
  const [estado, setEstado] = useState<PreviewDaCamada>({ data: null, loading: !!tenantId, error: false });
  const base = baseDoCliente(tenantId);
  const query = queryDaCamada(camada);
  useEffect(() => {
    if (!base) {
      setEstado({ data: null, loading: false, error: false });
      return;
    }
    let vivo = true;
    setEstado((e) => ({ ...e, loading: true, error: false }));
    void apiFetch(`${base}/preview${query}`, { token: accessToken })
      .then((out) => {
        if (vivo) setEstado({ data: out as ClientLayerPreview, loading: false, error: false });
      })
      .catch(() => {
        if (vivo) setEstado({ data: null, loading: false, error: true });
      });
    return () => {
      vivo = false;
    };
  }, [base, query, nonce, accessToken]);
  return estado;
}
