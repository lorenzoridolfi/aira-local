/**
 * O contexto do cliente na tela: uma camada, sua lista e o editor do item aceso.
 *
 * A peça serve às duas seções da aba do cliente no Squad Studio (spec
 * `2026-10-20-dossies-do-cliente-design.md` §5): **Diretrizes** monta só o editor
 * (`ClientLayerContent`), e **Dossiês** monta a lista dos documentos de um dossiê do
 * cliente na `ColunaDoAberto` (`ClientLayerTree`) e o editor do documento aceso no
 * conteúdo. A camada (`ClientLayerCamada`) diz de quem é o que se edita; hoje só a do
 * cliente tem tela.
 *
 * O primeiro item é sempre **Diretrizes** (tom de voz, regras, limites), fixo e único
 * por camada; os documentos vêm depois, por nome. Só a MJV chega aqui.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CircleAlert,
  FileText,
  FileUp,
  FolderInput,
  Link2,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Trash2,
  Type,
  Zap,
} from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Heading } from "@aira/ui/components/heading";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Textarea } from "@aira/ui/components/textarea";
import { ArtifactTree, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import { menuDoNo } from "@/components/shared/tree-context-menu";
import { ALTURA_DA_LINHA_DE_COMANDO } from "@/components/shared/ShelfCommandRow";
import { UsedByMenu } from "@/components/shared/UsedByMenu";
import { cn } from "@/lib/utils";
import { RECURSOS_DA_CAMADA } from "../studio/client/recursos-da-camada";
import { DETAIL_FRAME } from "../lib/catalog-card";
import { useAvisaRascunho } from "../lib/rascunho-sujo";
import { LabelHint } from "../studio/compose/sections/LabelHint";
import { MoverParaPastaDialog } from "../studio/client/DossieDoClienteDialogs";
import {
  useClientLayer,
  type ClientLayer,
  type ClientLayerCamada,
  type ClientLayerDoc,
  type ClientLayerDossie,
} from "../lib/use-client-layer";

/** O teto do motor (`client_layer.DIRETRIZES_MAX_CHARS`): a API recusa acima dele. */
export const DIRETRIZES_MAX_CHARS = 6000;
export const DIRETRIZES_ID = "diretrizes";

/** A ajuda do "Para que serve", no editor do documento e no diálogo que guarda um anexo
    da sessão nos documentos do cliente. */
export const AJUDA_DO_PARA_QUE_SERVE = "O agente escolhe o que abrir por esta frase.";

/** A partir de quantos documentos a lista ganha busca: abaixo disso, ela cabe no olho. */
const BUSCA_A_PARTIR_DE = 6;

const semAcento = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const ICONE = "size-3.5 shrink-0 text-muted-foreground";
const ICONE_DA_ORIGEM: Record<ClientLayerDoc["origem"], ReactNode> = {
  texto: <FileText className={ICONE} />,
  link: <Link2 className={ICONE} />,
  arquivo: <FileUp className={ICONE} />,
};

export interface ClientLayerView {
  layer: ClientLayer;
  selecionado: string;
  selecionar: (id: string) => void;
  /** "cliente" = a camada do cliente; "squad" = a deste squad para o cliente;
      "agente" = a de um agente para o cliente (só diretrizes). */
  ambito: "cliente" | "squad" | "agente";
  nomeDoCliente: string;
  /** Identifica a camada inteira (cliente, squad, agente): é a `key` do editor de
      diretrizes, para o rascunho de um agente não aparecer no de outro (revisão de
      19/10). Ausente, vale o `ambito`. */
  camadaId?: string;
  /** O alcance, na primeira linha de todo editor (spec 2026-10-19 §5.3). Sem ele
      vale a frase antiga de cada âmbito. */
  alcance?: string;
  /** Sob o alcance das diretrizes: o que é diretriz e o que mora em outro lugar
      (spec 2026-10-20 §5.2). */
  orientacao?: string;
  /** Sob o editor de diretrizes: o "Como o agente vê" (§5.4). Recebe se há rascunho. */
  abaixoDasDiretrizes?: (mudou: boolean) => ReactNode;
  /** Os agentes que podem abrir os documentos desta camada, no botão do cabeçalho de
      cada documento: na do cliente, todo agente dos squads dele. */
  leitores?: readonly string[];
}

/** O estado das duas metades. Nasce em Diretrizes, como o dossiê nasce no primeiro
    documento: a lista nunca abre vazia de seleção. `onGravou` é avisado depois de
    qualquer escrita que deu certo (o preview e as contagens da aba seguem o salvo). */
export function useClientLayerView(
  tenantId: string | null,
  nomeDoCliente: string,
  camada: ClientLayerCamada = {},
  onGravou?: () => void,
): ClientLayerView {
  const bruta = useClientLayer(tenantId, camada);
  const layer = useMemo<ClientLayer>(() => {
    if (!onGravou) return bruta;
    const avisa = <T,>(out: T): T => {
      if (out) onGravou();
      return out;
    };
    return {
      ...bruta,
      salvarDiretrizes: async (corpo) => avisa(await bruta.salvarDiretrizes(corpo)),
      criarDocumento: async (doc) => avisa(await bruta.criarDocumento(doc)),
      capturarLink: async (url, dossie) => avisa(await bruta.capturarLink(url, dossie)),
      editarDocumento: async (id, patch) => avisa(await bruta.editarDocumento(id, patch)),
      atualizarLink: async (id) => avisa(await bruta.atualizarLink(id)),
      apagarDocumento: async (id) => avisa(await bruta.apagarDocumento(id)),
      criarDossie: async (nome) => avisa(await bruta.criarDossie(nome)),
      renomearDossie: async (id, nome) => avisa(await bruta.renomearDossie(id, nome)),
      apagarDossie: async (id) => avisa(await bruta.apagarDossie(id)),
    };
    // `onGravou` muda a cada render de quem monta; o que importa é a camada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bruta]);
  const squadSlug = camada.squadSlug ?? null;
  const agentSlug = camada.agentSlug ?? null;
  const [selecionado, setSelecionado] = useState(DIRETRIZES_ID);
  useEffect(() => setSelecionado(DIRETRIZES_ID), [tenantId, squadSlug, agentSlug]);
  /* Documento que saiu (excluído aqui ou em outra aba) devolve a seleção às
     Diretrizes, em vez de deixar o editor apontando para o nada. */
  useEffect(() => {
    if (
      selecionado !== DIRETRIZES_ID &&
      !layer.loading &&
      !layer.data.documentos.some((d) => d.id === selecionado)
    ) {
      setSelecionado(DIRETRIZES_ID);
    }
  }, [layer.data.documentos, layer.loading, selecionado]);
  return {
    layer,
    selecionado,
    selecionar: setSelecionado,
    ambito: squadSlug ? "squad" : agentSlug ? "agente" : "cliente",
    nomeDoCliente,
    camadaId: `${tenantId ?? ""}|${squadSlug ?? ""}|${agentSlug ?? ""}`,
  };
}

/* ── A lista ─────────────────────────────────────────────────────────────── */

/** Em que dossiê o documento está, para a tela: o id, ou `null` quando ele não tem
    dossiê ou o dossiê dele não existe mais (o órfão conta como Sem dossiê). */
export function dossieDoDocumento(doc: ClientLayerDoc, dossies: readonly ClientLayerDossie[]): string | null {
  return doc.dossie && dossies.some((d) => d.id === doc.dossie) ? doc.dossie : null;
}

export function ClientLayerTree({
  view,
  className,
  semDiretrizes = false,
  dossie,
}: {
  view: ClientLayerView;
  className?: string;
  /** A lista de Documentos do cliente na aba dele: as Diretrizes têm linha própria
      no primeiro nível, e aqui ficam só os documentos. */
  semDiretrizes?: boolean;
  /** Um dossiê do cliente aberto (spec 2026-10-20 §10.1): a lista mostra só os documentos
      dele, e o documento novo nasce nele. `null` é a linha Sem dossiê, que só recebe o
      que já existia; ausente, todos (a camada do squad, que não tem dossiês). */
  dossie?: string | null;
}) {
  const { layer, selecionado, selecionar } = view;
  const [dialogo, setDialogo] = useState<"link" | "arquivo" | null>(null);
  const [apagando, setApagando] = useState<ClientLayerDoc | null>(null);
  const [movendo, setMovendo] = useState<ClientLayerDoc | null>(null);
  const [busca, setBusca] = useState("");
  const dossies = layer.data.dossies;
  const daPasta = useMemo(
    () =>
      dossie === undefined
        ? layer.data.documentos
        : layer.data.documentos.filter((d) => dossieDoDocumento(d, dossies) === dossie),
    [layer.data.documentos, dossies, dossie],
  );
  const noDossie = dossie ? { dossie } : {};
  /* Sem dossiê é o grupo do que ficou para trás: documento novo nasce num dossiê, e o
     que está aqui se move para um. */
  const podeAdicionar = !layer.agentOnly && dossie !== null;
  const podeMover = dossie !== undefined && dossies.length > 0;
  const comBusca = daPasta.length >= BUSCA_A_PARTIR_DE;
  const documentos = useMemo(() => {
    const termo = semAcento(busca.trim());
    if (!comBusca || !termo) return daPasta;
    return daPasta.filter((d) => semAcento(`${d.nome} ${d.descricao}`).includes(termo));
  }, [daPasta, busca, comBusca]);

  const nos = useMemo<TreeNode[]>(
    () => [
      ...(semDiretrizes
        ? []
        : [{
            id: DIRETRIZES_ID,
            name: "Diretrizes",
            kind: "file" as const,
            icon: <ScrollText className={ICONE} />,
            /* Sem `source` o `ArtifactTree` não ativa o nó no clique. */
            source: DIRETRIZES_ID,
          }]),
      ...documentos.map((doc) => ({
        id: doc.id,
        name: doc.nome,
        kind: "file" as const,
        icon: ICONE_DA_ORIGEM[doc.origem],
        source: doc,
        /* Sem "Para que serve" o catálogo do agente diz só "Material do cliente: X", e sem
           busca no motor é por essa frase que ele decide abrir (spec 2026-10-20-anexos §3). */
        actionsIdle: doc.descricao.trim() ? undefined : (
          <span role="img" aria-label="Sem para que serve" title="Sem para que serve">
            <CircleAlert className="size-3.5 text-warning" />
          </span>
        ),
        actions: [
          ...(doc.origem === "link"
            ? [{
                id: "atualizar",
                label: "Atualizar",
                icon: <RefreshCw className="size-3.5" />,
                onSelect: () => void layer.atualizarLink(doc.id),
              }]
            : []),
          ...(podeMover
            ? [{
                id: "mover",
                label: "Mover para…",
                icon: <FolderInput className="size-3.5" />,
                onSelect: () => setMovendo(doc),
              }]
            : []),
          {
            id: "excluir",
            label: "Excluir",
            icon: <Trash2 className="size-3.5" />,
            tone: "destructive" as const,
            onSelect: () => setApagando(doc),
          },
        ],
      })),
    ],
    [layer, semDiretrizes, documentos, podeMover],
  );

  const novoTexto = async () => {
    const doc = await layer.criarDocumento({ nome: "Novo documento", corpoMd: "", origem: "texto", ...noDossie });
    if (doc && typeof doc === "object") selecionar(doc.id);
  };

  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)}>
      {/* Sem pastas na v4 (`recursos-da-camada.ts`) não há "antes dos dossiês". */}
      {dossie === null && RECURSOS_DA_CAMADA.dossiesDoCliente && (
        <p className="px-2 text-caption text-muted-foreground">
          Documentos de antes dos dossiês. Mova cada um para um dossiê pelo ⋮.
        </p>
      )}
      {/* A camada do agente só tem diretrizes: nada a adicionar. */}
      {podeAdicionar && (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="dashed" size="xs" className={cn("w-full justify-center gap-1.5", ALTURA_DA_LINHA_DE_COMANDO)}>
            <Plus className="size-3.5" />
            Adicionar documento
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent size="xs" align="start" className="w-48">
          <DropdownMenuItem onSelect={() => void novoTexto()}>
            <Type className="size-3.5" />
            Texto
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialogo("link")}>
            <Link2 className="size-3.5" />
            Link
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialogo("arquivo")}>
            <FileUp className="size-3.5" />
            Arquivo
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      )}

      {comBusca && (
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Buscar documento"
            placeholder="Nome ou para que serve"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="h-7 pl-8 text-caption"
          />
        </div>
      )}

      <ArtifactTree
        nodes={nos}
        mode="navigate"
        size="xs"
        selectedId={selecionado}
        onActivate={(node: TreeNode) => selecionar(node.id)}
        renderContextMenu={menuDoNo}
        /* O documento se arrasta para um dossiê da coluna (21/10), como em Dossiês; as
           Diretrizes não saem do lugar. */
        nodeDragData={podeMover ? (node: TreeNode) => (node.id === DIRETRIZES_ID ? undefined : node.id) : undefined}
      />
      {comBusca && busca.trim() && documentos.length === 0 && (
        <p className="px-2 text-caption text-muted-foreground">Nenhum documento com esse termo.</p>
      )}

      <LinkDialog
        open={dialogo === "link"}
        onOpenChange={(open) => !open && setDialogo(null)}
        onCapture={async (url) => {
          const doc = await (dossie ? layer.capturarLink(url, dossie) : layer.capturarLink(url));
          if (doc && typeof doc === "object") selecionar(doc.id);
          return doc !== null;
        }}
      />
      <ArquivoDialog
        open={dialogo === "arquivo"}
        onOpenChange={(open) => !open && setDialogo(null)}
        onSend={async (arquivo, conteudo) => {
          const doc = await layer.criarDocumento({
            nome: arquivo.replace(/\.(md|txt)$/i, ""),
            corpoMd: conteudo,
            origem: "arquivo",
            arquivo,
            ...noDossie,
          });
          if (doc && typeof doc === "object") selecionar(doc.id);
          return doc !== null;
        }}
      />
      <MoverDocumentoDialog
        doc={movendo}
        dossies={dossies}
        onOpenChange={(open) => !open && setMovendo(null)}
        onMover={(id, destino) => layer.editarDocumento(id, { dossie: destino })}
      />
      <ExcluirDocumentoDialog
        doc={apagando}
        onOpenChange={(open) => !open && setApagando(null)}
        onExcluir={(id) => layer.apagarDocumento(id)}
      />
    </div>
  );
}

/** Os diálogos guardam o último alvo enquanto fecham: o pai zera o alvo no fechar, e sem
    isso o título e o nome trocavam durante a animação de saída. */
function useUltimo<T>(valor: T | null): T | null {
  const ultimo = useRef(valor);
  if (valor !== null) ultimo.current = valor;
  return valor ?? ultimo.current;
}

function ExcluirDocumentoDialog({
  doc,
  onOpenChange,
  onExcluir,
}: {
  doc: ClientLayerDoc | null;
  onOpenChange: (open: boolean) => void;
  onExcluir: (id: string) => Promise<boolean>;
}) {
  const alvo = useUltimo(doc);
  const [excluindo, setExcluindo] = useState(false);
  const excluir = async () => {
    if (!alvo) return;
    setExcluindo(true);
    const ok = await onExcluir(alvo.id);
    setExcluindo(false);
    if (ok) onOpenChange(false);
  };
  return (
    <Dialog open={doc !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xs">
        <DialogHeader>
          <DialogTitle>Excluir este documento?</DialogTitle>
          <DialogDescription>
            Os agentes deixam de ler “{alvo?.nome}” nas próximas sessões.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button variant="destructive" disabled={excluindo} onClick={() => void excluir()}>
            {excluindo ? "Excluindo…" : "Excluir documento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Mover o documento para outro dossiê do cliente (spec 2026-10-20 §10.1, fechado em
    21/10): é o único jeito de tirar um documento de Sem dossiê. */
/** Mover o documento para outro dossiê: o diálogo genérico das pastas do cliente. */
function MoverDocumentoDialog({
  doc,
  dossies,
  onOpenChange,
  onMover,
}: {
  doc: ClientLayerDoc | null;
  dossies: readonly ClientLayerDossie[];
  onOpenChange: (open: boolean) => void;
  onMover: (id: string, destino: string) => Promise<boolean>;
}) {
  return (
    <MoverParaPastaDialog
      item={doc}
      pastas={dossies}
      pastaDe={(d) => dossieDoDocumento(d, dossies)}
      onOpenChange={onOpenChange}
      onMover={onMover}
    />
  );
}

function LinkDialog({
  open,
  onOpenChange,
  onCapture,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCapture: (url: string) => Promise<boolean>;
}) {
  const [url, setUrl] = useState("");
  const [capturando, setCapturando] = useState(false);
  useEffect(() => {
    if (open) setUrl("");
  }, [open]);
  const capturar = async () => {
    setCapturando(true);
    const ok = await onCapture(url.trim());
    setCapturando(false);
    if (ok) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Adicionar link</DialogTitle>
          <DialogDescription>
            A página é lida agora e vira um documento. Use Atualizar para ler de novo.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="client-layer-url">Endereço</Label>
          <Input
            id="client-layer-url"
            value={url}
            autoFocus
            placeholder="https://"
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && url.trim() && !capturando && void capturar()}
          />
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button disabled={!url.trim() || capturando} onClick={() => void capturar()}>
            {capturando ? "Capturando…" : "Capturar página"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ArquivoDialog({
  open,
  onOpenChange,
  onSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSend: (arquivo: string, conteudo: string) => Promise<boolean>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const escolher = async (file: File | undefined) => {
    if (!file) return;
    const ok = await onSend(file.name, await file.text());
    if (input.current) input.current.value = "";
    if (ok) onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Enviar arquivo</DialogTitle>
          <DialogDescription>
            Se o arquivo tiver dado pessoal, anonimize antes de enviar: os agentes leem o texto
            como está. Por enquanto, .md e .txt.
          </DialogDescription>
        </DialogHeader>
        <input
          ref={input}
          type="file"
          accept=".md,.txt"
          className="hidden"
          aria-label="Escolher arquivo"
          onChange={(e) => void escolher(e.target.files?.[0])}
        />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => input.current?.click()}>Escolher arquivo</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ── O editor ────────────────────────────────────────────────────────────── */

export function ClientLayerContent({
  view,
  className,
  moldura = false,
}: {
  view: ClientLayerView;
  className?: string;
  /** O editor dentro do card da ficha (`DETAIL_FRAME`), como o documento de um
      dossiê: é a pasta do cliente em Dossiês. Na ficha do squad, que já é um card,
      o editor vem sem a moldura. */
  moldura?: boolean;
}) {
  const { layer, selecionado } = view;
  const doc = layer.data.documentos.find((d) => d.id === selecionado);
  /* A leitura falhou: nada de editor vazio, que salvo apagaria o que existe. Carregando,
     o mesmo: o editor só nasce com o salvo em mãos. */
  if (layer.error) {
    return (
      <p role="alert" className={cn("py-8 text-center text-small text-destructive", className)}>
        Não foi possível carregar {doc === undefined && selecionado === DIRETRIZES_ID ? "as diretrizes" : "os documentos"} de{" "}
        {view.nomeDoCliente}. Recarregue a página.
      </p>
    );
  }
  if (layer.loading && !doc && !layer.data.diretrizes) {
    return <p className={cn("py-8 text-center text-small text-muted-foreground", className)}>Carregando…</p>;
  }
  return (
    <div className={cn("flex min-w-0 flex-col gap-4", className)}>
      {doc ? (
        <DocumentoEditor
          key={`${doc.id}:${doc.atualizadoEm}`}
          doc={doc}
          layer={layer}
          moldura={moldura}
          alcance={view.alcance}
          leitores={view.leitores}
        />
      ) : (
        <DiretrizesEditor
          key={`${view.camadaId ?? view.ambito}:${layer.data.diretrizes?.atualizadoEm ?? ""}`}
          view={view}
          moldura={moldura}
        />
      )}
    </div>
  );
}

/** O card do item aceso: o nome à esquerda e Reverter/Salvar na outra ponta, no
    lugar de onde a ficha do documento de dossiê os tem (`KnowledgeDocPanel`). Com
    `moldura`, a borda e o fundo do card, na largura inteira do conteúdo; sem, só o
    cabeçalho e o corpo. Também é o card do complemento de um documento do acervo
    (`studio/client/ComplementoDoAcervo.tsx`). Sem `onSalvar` o card é só de leitura: sem
    Reverter nem Salvar (a vista que só lê não é o editor desligado). */
export function CardDaCamada({
  titulo,
  descricao,
  dica,
  onReverter,
  onSalvar,
  mudou = false,
  podeSalvar = mudou,
  moldura,
  acoes,
  children,
}: {
  titulo: string;
  descricao?: ReactNode;
  /** A explicação do card no ⓘ ao lado do título (`LabelHint`), como a descrição do
      squad na ficha dele (desde 21/10): o que se lê uma vez não ocupa linha. */
  dica?: string;
  /** À esquerda de Reverter e Salvar: o que se consulta sobre o item, como os agentes
      que o leem. */
  acoes?: ReactNode;
  onReverter?: () => void;
  /** Devolve quando a gravação termina: enquanto isso o card diz "Salvando…" e não aceita
      um segundo clique. Ausente, o card é só de leitura. */
  onSalvar?: () => void | Promise<unknown>;
  mudou?: boolean;
  podeSalvar?: boolean;
  moldura: boolean;
  children: ReactNode;
}) {
  const [salvando, setSalvando] = useState(false);
  useAvisaRascunho(mudou);
  const salvar = async () => {
    if (!onSalvar) return;
    setSalvando(true);
    try {
      await onSalvar();
    } finally {
      setSalvando(false);
    }
  };
  return (
    <div className={cn("flex w-full flex-col gap-4", moldura && DETAIL_FRAME)}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-1.5">
            <Heading variant="h4" as="h2" className="truncate">
              {titulo}
            </Heading>
            {dica && <LabelHint texto={dica} />}
          </span>
          {descricao && <p className="text-caption text-muted-foreground">{descricao}</p>}
        </div>
        {/* `xs`, como os botões das ações do estúdio (22/10). */}
        <div className="flex shrink-0 items-center gap-2">
          {acoes}
          {onSalvar && (
            <>
              <Button variant="ghost" size="xs" disabled={!mudou || salvando} onClick={onReverter}>
                Reverter
              </Button>
              <Button size="xs" disabled={!podeSalvar || salvando} onClick={() => void salvar()}>
                {salvando ? "Salvando…" : "Salvar"}
              </Button>
            </>
          )}
        </div>
      </div>
      {children}
    </div>
  );
}

/** Quem lê o documento, no botão discreto da biblioteca (`UsedByMenu`): o número em repouso
    e, ao clicar ou passar o mouse, o cartão com os agentes. Mesmo ícone e mesma conta da
    ficha do dossiê, porque quem abre um documento é o agente. */
export function AgentesQueLeem({ nomes }: { nomes: readonly string[] }) {
  return (
    <UsedByMenu
      items={nomes}
      icon={<Zap />}
      label="Agentes que leem este documento"
      noun="agente"
    />
  );
}

/** O campo de texto com o teto de caracteres embaixo, que fica vermelho quando passa:
    as diretrizes e o complemento têm o mesmo teto do motor e a mesma conta. */
export function CampoComTeto({
  id,
  rotulo,
  value,
  onChange,
  placeholder,
  max,
}: {
  id?: string;
  /** O `aria-label` do campo, quando não há `Label` ligado pelo `id`. */
  rotulo?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  max: number;
}) {
  return (
    <>
      <Textarea
        id={id}
        aria-label={rotulo}
        value={value}
        rows={14}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="font-mono text-small"
      />
      {/* Sem contador: o limite só aparece quando o texto passa dele. */}
      {value.length > max && (
        <span role="alert" className="text-caption text-destructive">
          O texto passa de {max.toLocaleString("pt-BR")} caracteres. Encurte para salvar.
        </span>
      )}
    </>
  );
}

export const PLACEHOLDER_DAS_DIRETRIZES = [
  "Ex.: Trate o leitor por você.",
  "Nunca cite concorrentes pelo nome.",
  "Números sempre com a fonte e o período.",
].join("\n");

function DiretrizesEditor({ view, moldura }: { view: ClientLayerView; moldura: boolean }) {
  const { layer, ambito, nomeDoCliente, alcance, orientacao, abaixoDasDiretrizes } = view;
  const salvo = layer.data.diretrizes?.corpoMd ?? "";
  const [texto, setTexto] = useState(salvo);
  const longo = texto.length > DIRETRIZES_MAX_CHARS;
  const mudou = texto !== salvo;
  const frase =
    alcance ??
    (ambito === "cliente"
      ? `Tom de voz, regras e limites de ${nomeDoCliente}. Todo agente dos squads dele lê.`
      : `Só para este squad. Em conflito com as de ${nomeDoCliente}, estas valem.`);
  return (
    <CardDaCamada
      titulo="Diretrizes"
      descricao={
        orientacao ? (
          <>
            {frase}
            <span className="mt-1 block">{orientacao}</span>
          </>
        ) : (
          frase
        )
      }
      mudou={mudou}
      podeSalvar={mudou && !longo}
      onReverter={() => setTexto(salvo)}
      onSalvar={() => layer.salvarDiretrizes(texto)}
      moldura={moldura}
    >
      {/* O placeholder mostra o formato: tópicos curtos, um por linha, em markdown se
          quiser. É um texto só, sem lista nem ordem na tela. */}
      <CampoComTeto
        rotulo="Diretrizes"
        value={texto}
        onChange={setTexto}
        placeholder={PLACEHOLDER_DAS_DIRETRIZES}
        max={DIRETRIZES_MAX_CHARS}
      />
      {abaixoDasDiretrizes?.(mudou)}
    </CardDaCamada>
  );
}

function dataCurta(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("pt-BR");
}

function DocumentoEditor({
  doc,
  layer,
  moldura,
  alcance,
  leitores,
}: {
  doc: ClientLayerDoc;
  layer: ClientLayer;
  moldura: boolean;
  alcance?: string;
  leitores?: readonly string[];
}) {
  const [nome, setNome] = useState(doc.nome);
  const [descricao, setDescricao] = useState(doc.descricao);
  const [corpo, setCorpo] = useState(doc.corpoMd);
  const [atualizando, setAtualizando] = useState(false);
  const mudou = nome !== doc.nome || descricao !== doc.descricao || corpo !== doc.corpoMd;

  return (
    <CardDaCamada
      titulo={doc.nome}
      descricao={alcance}
      acoes={leitores && <AgentesQueLeem nomes={leitores} />}
      mudou={mudou}
      podeSalvar={mudou && nome.trim() !== ""}
      onReverter={() => {
        setNome(doc.nome);
        setDescricao(doc.descricao);
        setCorpo(doc.corpoMd);
      }}
      onSalvar={() => layer.editarDocumento(doc.id, { nome, descricao, corpoMd: corpo })}
      moldura={moldura}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="client-layer-nome">Nome</Label>
          <Input id="client-layer-nome" value={nome} onChange={(e) => setNome(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="client-layer-descricao">Para que serve</Label>
          <Input
            id="client-layer-descricao"
            value={descricao}
            placeholder="Ex.: números de mercado do setor"
            aria-describedby="client-layer-descricao-ajuda"
            onChange={(e) => setDescricao(e.target.value)}
          />
          {/* O catálogo do motor mostra esta frase ao agente, e não há busca: é por ela
              que ele decide abrir o documento (spec 2026-10-20-anexos §3). */}
          <p
            id="client-layer-descricao-ajuda"
            className={cn("text-caption", descricao.trim() ? "text-muted-foreground" : "text-warning")}
          >
            {descricao.trim()
              ? AJUDA_DO_PARA_QUE_SERVE
              : `Sem esta frase, o agente vê só “Material do cliente: ${nome.trim() || doc.nome}”.`}
          </p>
        </div>
      </div>

      {doc.origem === "link" && doc.fonte && (
        <div className="flex items-center gap-2 text-caption text-muted-foreground">
          <Link2 className="size-3.5 shrink-0" />
          <a
            href={doc.fonte.localizador}
            target="_blank"
            rel="noreferrer"
            className="min-w-0 truncate underline-offset-2 hover:underline"
          >
            {doc.fonte.localizador}
          </a>
          {doc.fonte.capturado_em && (
            <span className="shrink-0">· lida em {dataCurta(doc.fonte.capturado_em)}</span>
          )}
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto shrink-0"
            disabled={atualizando}
            onClick={async () => {
              setAtualizando(true);
              await layer.atualizarLink(doc.id);
              setAtualizando(false);
            }}
          >
            <RefreshCw className="size-3.5" />
            {atualizando ? "Atualizando…" : "Atualizar"}
          </Button>
        </div>
      )}
      {doc.origem === "arquivo" && doc.fonte && (
        <p className="flex items-center gap-2 text-caption text-muted-foreground">
          <FileUp className="size-3.5 shrink-0" />
          Enviado de {doc.fonte.localizador}
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="client-layer-corpo">Conteúdo</Label>
        <Textarea
          id="client-layer-corpo"
          value={corpo}
          rows={14}
          onChange={(e) => setCorpo(e.target.value)}
          className="font-mono text-small"
        />
      </div>
    </CardDaCamada>
  );
}

