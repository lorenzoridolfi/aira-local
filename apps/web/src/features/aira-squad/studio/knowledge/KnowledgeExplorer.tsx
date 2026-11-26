/**
 * KnowledgeExplorer — a seção Dossiês do Estúdio (aba Dossiês do compor).
 *
 * Terceiro pilar da demo (squads · personas · conhecimento): documentos que podem ser
 * vinculados a agentes e anexados como base de tasks. Master-detail como Squads/Agentes:
 * árvore de pastas à esquerda, e à direita a LISTA — ou o detalhe do doc selecionado
 * (KnowledgeDocPanel), inline, sem modal.
 *
 * ⚠ **Nada aqui é mock desde o CRUD de dossiês.** O acervo vem de
 * `GET /squad/v1/dossiers` e os dez gestos escrevem nas nove rotas, por
 * `use-studio-dossiers`. O que a tela mostra é o que o banco tem — e o que ela recusa é
 * o que o banco recusaria. Três consequências que mudaram o arquivo:
 *
 * - **A hierarquia de pastas acabou.** O dossiê é o agrupamento e não aninha: não há
 *   coluna de pasta-mãe em `ai_crew.dossier`. Por isso "Nova subpasta" e "Mover" de
 *   pasta saíram do menu (D-5) — eram gestos que a tela oferecia e o banco não sustenta.
 * - **Abrir um documento é assíncrono.** A listagem não traz `body` (27× mais bytes que
 *   o metadado), então o corpo é buscado no clique. A linha diz "Abrindo…" enquanto
 *   isso, e o painel só monta depois — piscar um painel vazio é pior que esperar.
 * - **O que se pode escrever depende da ORIGEM.** Dossiê `files` foi ingerido do
 *   repositório do motor e a tela não o edita; `panel` nasceu aqui. O prefixo `corpus:`
 *   do id deixou de responder isso (ver `idsSomenteLeitura`).
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Download,
  FolderInput,
  FolderPlus,
  FolderUp,
  Pencil,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@aira/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@aira/ui/components/context-menu";
import { Moldura, SOB_A_TRILHA, Trilha } from "@/features/aira-squad/components/Moldura";
import { plural } from "@/features/aira-squad/lib/readout";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { ArtifactTree, toggleOpen, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import { folderIcon } from "@/components/shared/tree-icons";
import { ShelfCommandRow } from "@/components/shared/ShelfCommandRow";
import type { ArtifactRowAction } from "@aira/ui/components/artifact-row";
import { useConfirm } from "@/hooks/use-confirm";
import { slugify } from "@/lib/slugify";
import { useFileDropZone } from "@/features/workspaces/components/attachments/use-file-drop-zone";
import {
  dossierDocs,
  dossierFolders,
  enderecosDosDocs,
  idDaPasta,
  idsSomenteLeitura,
  slugDaPasta,
} from "@/features/aira-squad/studio/lib/dossier-to-knowledge";
import type { AcervoDeDossies } from "@/features/aira-squad/studio/lib/use-studio-dossiers";
import type { Bloqueador } from "@/features/aira-squad/studio/lib/dossiers-api";
import {
  KNOWLEDGE_SORTS,
  childFolders,
  matchesKnowledgeSearch,
  sortKnowledgeDocs,
  type KnowledgeDoc,
  type KnowledgeFolder,
  type KnowledgeSort,
} from "@/features/knowledge/knowledge-nav";
import { KnowledgeDocRow, KNOWLEDGE_TYPE_ICONS } from "./KnowledgeDocRow";
import { KnowledgeFolderCards, type KnowledgeFolderCard } from "./KnowledgeFolderCards";
import { KnowledgeDocPanel } from "./KnowledgeDocPanel";
import { downloadDoc } from "@/features/knowledge/knowledge-upload";

/* ⚠ `dossier_slice_version.body` é TEXTO — não há binário no modelo. Markdown e texto
   entram como são; PDF e Office passam pela extração no servidor (item 7.5, 31/10) e
   entram como o texto extraído, num `.md` com o nome do arquivo. O original não fica. */
const EXTENSOES_DE_TEXTO = [".md", ".txt"];
const EXTENSOES_EXTRAIDAS = [".pdf", ".docx", ".pptx", ".xlsx"];
const EXTENSOES_ACEITAS = [...EXTENSOES_DE_TEXTO, ...EXTENSOES_EXTRAIDAS];
const UPLOAD_ACCEPT = EXTENSOES_ACEITAS.join(",");

const terminaEm = (nome: string, extensoes: readonly string[]) =>
  extensoes.some((ext) => nome.toLowerCase().endsWith(ext));

// Ids da árvore (padrão path-like do squad-tree): kf:<pasta>/doc:<id>.
const KFOLDER = (folderId: string) => `kf:${folderId}`;
const KDOC = (folderId: string, docId: string) => `${KFOLDER(folderId)}/doc:${docId}`;

/**
 * Árvore: uma pasta por dossiê, com os documentos dentro. Cada pasta carrega a contagem
 * no meta e ⋮/menu de contexto; docs idem. Com busca ativa, pastas sem nenhum doc que
 * case somem (prune).
 *
 * Sem recursão desde o CRUD: o dossiê não aninha. A função continua parametrizada por
 * `parentId` porque `childFolders` é compartilhado com a tela Conhecimento, que aninha.
 */
function buildKnowledgeNodes(
  docs: KnowledgeDoc[],
  folders: KnowledgeFolder[],
  openIds: ReadonlySet<string>,
  pruneEmpty: boolean,
  folderActions: (folder: KnowledgeFolder) => ArtifactRowAction[],
  docActions: (doc: KnowledgeDoc) => ArtifactRowAction[],
  abrindoId: string | null,
): TreeNode[] {
  return childFolders(folders, null).flatMap((folder) => {
    const folderId = KFOLDER(folder.id);
    const own = docs.filter((d) => d.category === folder.id);
    const children: TreeNode[] = own.map((doc) => {
      const Icon = KNOWLEDGE_TYPE_ICONS[doc.type];
      return {
        id: KDOC(folder.id, doc.id),
        name: doc.name,
        kind: "file" as const,
        icon: <Icon className="size-3.5 shrink-0" />,
        // O corpo está sendo buscado: o aviso vai no MESMO slot do ⋮, onde a pessoa
        // já está olhando por ter acabado de clicar.
        ...(abrindoId === doc.id ? { actionsIdle: "Abrindo…" } : {}),
        actions: docActions(doc),
        source: doc,
      };
    });
    if (pruneEmpty && children.length === 0) return [];
    return [
      {
        id: folderId,
        name: folder.label,
        kind: "folder" as const,
        icon: folderIcon(openIds.has(folderId)),
        // Contagem no slot do ⋮: em repouso mostra o número; hover vira o menu.
        actionsIdle: String(own.length),
        actions: folderActions(folder),
        children,
        source: folder,
      },
    ];
  });
}

export function KnowledgeExplorer({
  acervo,
  query,
  usedBy,
  agentsUsing,
  header,
  canUpload,
  docPedido,
  onDocPedidoConsumido,
}: {
  /** O acervo e as sete escritas, de `useStudioDossiers`.
   *
   * ⚠ **Chega por prop, e o hook é montado pelo `ComposeView`** — não aqui. O acervo
   * alimenta cinco consumidores fora desta aba (o elenco, a ficha do agente, o plano,
   * o repertório e a validação do compor); carregá-lo só quando a aba Dossiês abre
   * deixaria todos eles vazios até alguém visitar a aba, e a validação acusaria
   * "o dossiê X não existe" no assento de quem nunca entrou aqui. */
  acervo: AcervoDeDossies;
  /** Busca do header do LibraryView (no lugar das tabs de tema). */
  query: string;
  /** Id do doc que alguém de fora pediu para abrir — o "Editar em Dossiês" do
      repertório do agente. Devolvido por `onDocPedidoConsumido`. */
  docPedido?: string | null;
  onDocPedidoConsumido?: () => void;
  /** O cabeçalho da seção, renderizado sobre a coluna do CONTEÚDO — não acima das
      duas. Mesma prop, mesma razão e mesmo `LibrarySectionHeader` do `AgentsExplorer`
      e do `MethodShelf`: a navegação da esquerda tem largura própria, e uma célula
      reservada aqui em cima ora sobraria ora faltaria. Ausente, o explorer fica só com
      as duas colunas. */
  header?: ReactNode;
  /** Nomes de squads/experts vinculados a um doc (chips "Usado por" e aviso no apagar).
      Ausente = sem vínculos no contexto. */
  usedBy?: (docId: string) => string[];
  /** Nomes dos AGENTES que abrem o doc — o menu "Usado por" do detalhe. Separado do
      `usedBy` acima de propósito: aquele lista todo vínculo que se desfaz ao apagar
      (squads inclusive) e é o que o diálogo destrutivo precisa dizer; este conta uma
      entidade só, que é o que o botão promete no rótulo. */
  agentsUsing?: (docId: string) => string[];
  /** Quem cura o acervo? Governa TODAS as escritas — não só o envio de arquivo.
      O nome ficou do tempo em que upload era o único gesto gravado; hoje ele também
      esconde criar/renomear/apagar/mover, pasta e documento. Obrigatória de propósito:
      default liberando seria fail-open, e o dono da tela é quem decide (ver
      `canCurateLibrary`). Esconder botão não é controle de acesso: quem barra de
      verdade é o `require_mjv_admin` das sete rotas de escrita. */
  canUpload: boolean;
}) {
  const confirm = useConfirm();
  const {
    dossiers,
    loading,
    error,
    salvando,
    criarDossie,
    renomearDossie,
    apagarDossie,
    salvarSlice,
    extrairTexto,
    apagarSlice,
    moverSlice,
    carregarCorpo,
  } = acervo;

  /* **Uma fonte só.** Saíram daqui o `ownDocs`/`ownFolders` em `useState` (os mocks) E
     os props `corpusDocs`/`corpusFolders`, que o `ComposeView` derivava do store por
     `useCorpusDossiers`. Enquanto o acervo vinha metade da fixture e metade do corpus,
     as duas entradas faziam sentido; com a rota, elas passaram a ser o MESMO dado
     chegando por dois caminhos — e dois caminhos para o mesmo dado é justamente o que
     esta entrega veio desfazer. O que a tela mostra é o que `useStudioDossiers`
     carregou, adaptado aqui. */
  const docs = useMemo(() => dossierDocs(dossiers), [dossiers]);
  const folders = useMemo(() => dossierFolders(dossiers), [dossiers]);

  /** Os ids que a tela não escreve (dossiê ingerido) e o endereço `(slug, filename)`
      que as rotas pedem. Os dois derivam do acervo, não do id. */
  const somenteLeitura = useMemo(() => idsSomenteLeitura(dossiers), [dossiers]);
  const enderecos = useMemo(() => enderecosDosDocs(dossiers), [dossiers]);

  // Diálogos de pasta: criar e renomear (null = fechado). Sem "mover" e sem
  // "nova subpasta" — o dossiê não aninha.
  const [creating, setCreating] = useState<{ name: string } | null>(null);
  const [renaming, setRenaming] = useState<KnowledgeFolder | null>(null);
  // Doc em renomeação (⋮ Editar — só o nome) e em movimentação (⋮ Mover).
  const [renamingDoc, setRenamingDoc] = useState<KnowledgeDoc | null>(null);
  const [movingDoc, setMovingDoc] = useState<KnowledgeDoc | null>(null);
  const [moveTarget, setMoveTarget] = useState<string>("");
  /** Quem impede um arquivamento — o corpo estruturado do 409 (R25). */
  const [bloqueio, setBloqueio] = useState<{ o_que: string; quem: Bloqueador[] } | null>(
    null,
  );

  /* O documento aberto é DERIVADO, e não copiado: guardar o objeto num `useState`
     deixaria o painel com um retrato do documento de antes da última gravação — e o
     corpo, que chega depois por `carregarCorpo`, nunca apareceria nele. */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = selectedId ? (docs.find((d) => d.id === selectedId) ?? null) : null;
  /** O documento cujo corpo está sendo buscado — o "Abrindo…" da linha. */
  const [abrindo, setAbrindo] = useState<string | null>(null);

  // Ordenação do grid — controle na linha do "Nova pasta" (padrão favoritos).
  const [sort, setSort] = useState<KnowledgeSort>("recent");
  // Pastas abertas na árvore — multi-open.
  const [openIds, setOpenIds] = useState<Set<string>>(new Set());
  // Última pasta aberta/clicada — destino de upload e de docs novos.
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const searching = query.trim().length > 0;
  const rootFolders = childFolders(folders, null);
  /* Destinos de "mover documento": os dossiês que a tela PODE escrever, em um nível só
     — não há indentação a mostrar porque não há aninhamento. */
  const destinos = rootFolders.filter((f) => !somenteLeitura.has(f.id));

  // Pasta-alvo de uploads/criações: a ativa (se ainda existe) ou a 1ª raiz.
  const targetFolderId =
    (activeFolderId && folders.some((f) => f.id === activeFolderId)
      ? activeFolderId
      : null) ?? rootFolders[0]?.id;

  const toggleFolder = (id: string) => {
    if (searching) return; // árvore forçada aberta durante a busca
    setOpenIds((prev) => toggleOpen(prev, id));
  };

  /** O endereço de um documento nas rotas. `null` só acontece com id de fora do acervo. */
  const enderecoDe = (doc: KnowledgeDoc) => enderecos.get(doc.id) ?? null;

  /** Busca o corpo do documento e o guarda no store, marcando a linha enquanto isso.
   *
   * ⚠ Não DEVOLVE o texto: quem o entrega é o `docs` do próximo render, vindo do store.
   * Devolvê-lo aqui daria a quem chama uma cópia que envelhece na hora seguinte. */
  const buscarCorpo = async (doc: KnowledgeDoc): Promise<boolean> => {
    const endereco = enderecoDe(doc);
    if (!endereco) return false;
    setAbrindo(doc.id);
    const ok = await carregarCorpo(endereco.slug, endereco.filename);
    setAbrindo(null);
    return ok;
  };

  /* ── Abrir ── */

  const abrirDoc = async (doc: KnowledgeDoc) => {
    if (doc.content !== undefined) {
      setSelectedId(doc.id);
      return;
    }
    // Só abre se o corpo resolveu: o painel sem texto é indistinguível de um
    // documento em branco, e mandaria a pessoa editar o que ela não leu.
    if (await buscarCorpo(doc)) setSelectedId(doc.id);
  };

  useEffect(() => {
    if (!docPedido) return;
    const pedido = docs.find((d) => d.id === docPedido);
    if (pedido) void abrirDoc(pedido);
    onDocPedidoConsumido?.();
    // Só o pedido dispara: `docs` muda a cada gravação, e depender dele reabriria o
    // detalhe no meio de outra coisa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docPedido]);

  /* ── Pastas (dossiês) ── */

  const createFolder = async () => {
    const nome = creating?.name.trim();
    if (!nome) return;
    /* O slug vem do CLIENTE, e é derivado do nome UMA vez — na criação. Renomear
       depois muda `name` e não o endereço: a rota é explícita sobre isso, e é o que
       impede a URL aberta no navegador de alguém de passar a apontar para outra coisa. */
    const slug = slugify(nome);
    if (!slug) {
      toast.error("Esse nome não produz um identificador utilizável");
      return;
    }
    setCreating(null);
    const ok = await criarDossie(slug, { name: nome });
    if (!ok) return;
    // Abre o dossiê novo e o torna alvo dos próximos envios.
    setOpenIds((prev) => new Set([...prev, KFOLDER(idDaPasta(slug))]));
    setActiveFolderId(idDaPasta(slug));
  };

  const deleteFolder = async (folder: KnowledgeFolder) => {
    const ok = await confirm({
      title: "Apagar este dossiê?",
      description:
        "Os documentos dele saem do acervo junto. O material fica arquivado — não é apagado do banco.",
      confirmLabel: "Apagar",
      tone: "destructive",
    });
    if (!ok) return;
    const quem = await apagarDossie(slugDaPasta(folder.id));
    if (quem.length) {
      // Recusado por uso: o dossiê PERMANECE na árvore, e o diálogo diz quem impede.
      setBloqueio({ o_que: folder.label, quem });
      return;
    }
    setActiveFolderId((prev) => (prev === folder.id ? null : prev));
    setSelectedId((prev) => (prev?.startsWith(`${folder.id}/`) ? null : prev));
  };

  /* Sem menu no que veio do repositório. A alternativa — mostrar as ações e falhar no
     clique — é pior: a pessoa aprende que o botão não funciona em vez de ler que aquilo
     não é dela. Vale para a pasta (dossiê) e para o doc (slice). */
  const MOTIVO_REPOSITORIO = "O material deste dossiê vem do repositório do motor.";
  const soLeitura = (acao: string) =>
    toast.info(`${acao} não está disponível aqui.`, { description: MOTIVO_REPOSITORIO });

  const folderActions = (folder: KnowledgeFolder): ArtifactRowAction[] => {
    // Sem curadoria, nenhum ⋮: a lista fica navegável e sem promessa nenhuma.
    if (!canUpload) return [];
    if (somenteLeitura.has(folder.id)) {
      return [
        {
          id: "edit",
          label: "Editar",
          icon: <Pencil className="size-3.5" />,
          onSelect: () => soLeitura(`Renomear "${folder.label}"`),
        },
        {
          id: "delete",
          label: "Apagar",
          icon: <Trash2 className="size-3.5" />,
          tone: "destructive",
          onSelect: () => soLeitura(`Apagar "${folder.label}"`),
        },
      ];
    }
    return [
      {
        id: "edit",
        label: "Editar",
        icon: <Pencil className="size-3.5" />,
        onSelect: () => setRenaming(folder),
      },
      {
        id: "delete",
        label: "Apagar",
        icon: <Trash2 className="size-3.5" />,
        tone: "destructive",
        onSelect: () => void deleteFolder(folder),
      },
    ];
  };

  /* ── Documentos ── */

  /** Grava o documento. `corpo` ausente = manter o que está no banco (renomear). */
  const gravarDoc = async (
    doc: KnowledgeDoc,
    campos: { nome?: string; corpo?: string; descricao?: string },
  ): Promise<boolean> => {
    const endereco = enderecoDe(doc);
    if (!endereco) return false;
    const corpo = campos.corpo ?? doc.content;
    if (corpo === undefined) {
      /* Renomear exige o texto: `PUT` da slice grava a versão INTEIRA, e mandar corpo
         vazio apagaria o documento por um gesto que só prometia trocar o nome. */
      toast.error("Abra o documento antes de renomeá-lo");
      return false;
    }
    const r = await salvarSlice(endereco.slug, endereco.filename, {
      slice: campos.nome ?? doc.name,
      body: corpo,
      sources: doc.tags,
      /* Só quando editada: ausente, o servidor mantém a atual — e a `doc.description`
         pode ser só a derivada das fontes, que não deve virar descrição gravada. */
      ...(campos.descricao !== undefined && { description: campos.descricao }),
    });
    return Boolean(r);
  };

  const moveDocTo = async (doc: KnowledgeDoc, folderId: string) => {
    if (doc.category === folderId) return;
    const endereco = enderecoDe(doc);
    if (!endereco) return;
    if (somenteLeitura.has(folderId) || somenteLeitura.has(doc.category)) {
      soLeitura("Mover para este dossiê");
      return;
    }
    await moverSlice(endereco.slug, endereco.filename, slugDaPasta(folderId));
  };

  /** O Salvar do painel. A Descrição grava pelo `PUT` da slice, ainda no dossiê de
      origem; trocar o Tema é MOVER o documento, e é rota própria (`/move`) — não um
      campo do `PUT`. Antes a troca chegava aqui dentro do doc e era descartada em
      silêncio. Os dois podem vir no mesmo Salvar, nessa ordem. */
  const salvarDoPainel = async (atual: KnowledgeDoc, next: KnowledgeDoc) => {
    const mudouDescricao = next.description !== atual.description;
    const mudouTema = next.category !== atual.category;
    if (!mudouDescricao && !mudouTema) {
      await gravarDoc(atual, { nome: next.name, corpo: next.content });
      return;
    }
    if (mudouDescricao && !(await gravarDoc(atual, { descricao: next.description }))) return;
    if (mudouTema) await moveDocTo(atual, next.category);
  };

  const deleteDoc = async (doc: KnowledgeDoc) => {
    const endereco = enderecoDe(doc);
    if (!endereco) return;
    const links = usedBy?.(doc.id) ?? [];
    const ok = await confirm({
      title: "Apagar este documento?",
      /* O servidor recusa (409 → diálogo de bloqueio) enquanto um agente declara o
         documento por nome; o aviso adianta isso em vez de prometer desfazer o vínculo. */
      description: links.length
        ? `Ele está vinculado a ${links.join(", ")}. Se algum agente o usa por nome, desfaça o vínculo antes.`
        : "Ele sai do acervo e das respostas dos agentes. O histórico fica guardado no banco.",
      confirmLabel: "Apagar",
      tone: "destructive",
    });
    if (!ok) return;
    const quem = await apagarSlice(endereco.slug, endereco.filename);
    if (quem.length) {
      setBloqueio({ o_que: doc.name, quem });
      return;
    }
    setSelectedId((prev) => (prev === doc.id ? null : prev));
  };

  const handleDownload = async (doc: KnowledgeDoc) => {
    if (doc.content === undefined) {
      // O texto chega pelo store, um render depois — este clique não tem o que salvar.
      // Avisar é melhor que baixar um arquivo vazio por um botão que prometeu o
      // documento.
      if (await buscarCorpo(doc)) {
        toast.info("Documento carregado — clique de novo para baixar.");
      }
      return;
    }
    if (!downloadDoc(doc)) toast.info("Este documento não tem arquivo para baixar");
  };

  const docActions = (doc: KnowledgeDoc): ArtifactRowAction[] => {
    if (!canUpload) return [];
    /* Baixar é a única que FUNCIONA no dossiê do repositório: o texto é lido pela
       mesma rota de leitura, então há arquivo de verdade para salvar. Recusá-la seria
       mentira. */
    const baixar: ArtifactRowAction = {
      id: "download",
      label: "Baixar",
      icon: <Download className="size-3.5" />,
      onSelect: () => void handleDownload(doc),
    };
    if (somenteLeitura.has(doc.id)) {
      return [
        {
          id: "edit",
          label: "Editar",
          icon: <Pencil className="size-3.5" />,
          onSelect: () => soLeitura(`Editar "${doc.name}"`),
        },
        {
          id: "move",
          label: "Mover",
          icon: <FolderInput className="size-3.5" />,
          onSelect: () => soLeitura(`Mover "${doc.name}"`),
        },
        baixar,
        {
          id: "delete",
          label: "Apagar",
          icon: <Trash2 className="size-3.5" />,
          tone: "destructive",
          onSelect: () => soLeitura(`Apagar "${doc.name}"`),
        },
      ];
    }
    return [
      {
        id: "edit",
        label: "Editar",
        icon: <Pencil className="size-3.5" />,
        // Editar pelo ⋮ mexe SÓ no nome (o resto vive no painel de detalhe).
        onSelect: () => setRenamingDoc({ ...doc }),
      },
      {
        id: "move",
        label: "Mover",
        icon: <FolderInput className="size-3.5" />,
        onSelect: () => {
          setMovingDoc(doc);
          setMoveTarget(doc.category);
        },
      },
      baixar,
      {
        id: "delete",
        label: "Apagar",
        icon: <Trash2 className="size-3.5" />,
        tone: "destructive",
        onSelect: () => void deleteDoc(doc),
      },
    ];
  };

  const addFiles = async (files: File[]) => {
    // Guarda única de todas as portas: o input, o botão da linha de comando e a
    // dropzone desembocam aqui. Redundante com o que a UI já esconde, e é assim que se
    // quer — esconder botão não é controle de acesso.
    if (!canUpload) return;
    if (!files.length) return;
    if (!targetFolderId) {
      toast.error("Crie um dossiê antes de enviar arquivos");
      return;
    }
    if (somenteLeitura.has(targetFolderId)) {
      toast.error("Este dossiê não recebe arquivo", {
        description: MOTIVO_REPOSITORIO,
      });
      return;
    }
    /* Recusa NOMEANDO o motivo, e antes de subir qualquer coisa. Arrastar um PDF aqui
       é gesto razoável — o que não é razoável é aceitá-lo, guardar bytes ilegíveis na
       coluna de texto e devolver isso como documento no reload. */
    const recusados = files.filter((f) => !terminaEm(f.name, EXTENSOES_ACEITAS));
    if (recusados.length) {
      toast.error(
        recusados.length === 1
          ? `"${recusados[0].name}" não é um formato aceito`
          : `${recusados.length} arquivos não são de formato aceito`,
        { description: "O acervo recebe Markdown, texto, PDF, DOCX, PPTX e XLSX." },
      );
      return;
    }
    const slug = slugDaPasta(targetFolderId);
    for (const file of files) {
      // O título do documento é o nome do arquivo sem a extensão — é o que a árvore
      // mostra, e repetir ".md" em toda linha não informa nada.
      const titulo = file.name.replace(/\.[^.]+$/, "");
      const extraido = terminaEm(file.name, EXTENSOES_EXTRAIDAS);
      let texto: string;
      try {
        texto = extraido ? await extrairTexto(file) : await file.text();
      } catch (e) {
        toast.error(`"${file.name}" não entrou no acervo`, {
          description: e instanceof Error ? e.message : undefined,
        });
        continue;
      }
      if (!texto.trim()) {
        toast.error(`"${file.name}" está vazio`);
        continue;
      }
      await salvarSlice(slug, extraido ? `${titulo}.md` : file.name, {
        slice: titulo,
        body: texto,
      });
    }
  };

  // Dropzone compartilhada (mesma dos anexos do composer). Os handlers só são ligados
  // ao contêiner quando o envio é permitido (ver o `{...}` lá embaixo): sem eles
  // `isDragging` nunca vira true e o overlay "Solte os arquivos aqui" não aparece —
  // nada de convite para uma ação que seria descartada.
  const { isDragging, dropHandlers } = useFileDropZone((files) => void addFiles(files));

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    void addFiles(Array.from(e.target.files ?? []));
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  /* ── Árvore e grid ── */

  const filtered = docs.filter((d) => matchesKnowledgeSearch(d, query));
  const visible = sortKnowledgeDocs(filtered, sort);

  /** A pasta aberta no conteúdo — só vale enquanto ela existir. */
  const pastaAberta =
    (activeFolderId && folders.find((f) => f.id === activeFolderId)) || null;

  const docsDaPastaAberta = useMemo(
    () =>
      pastaAberta
        ? sortKnowledgeDocs(
            docs.filter((d) => d.category === pastaAberta.id),
            sort,
          )
        : [],
    [pastaAberta, docs, sort],
  );

  /** Os dossiês da grade, na ordem em que a árvore os lista. */
  const dossiesDaGrade: KnowledgeFolderCard[] = useMemo(
    () =>
      childFolders(folders, null).map((folder) => ({
        id: folder.id,
        label: folder.label,
        docs: docs.filter((d) => d.category === folder.id),
      })),
    [docs, folders],
  );

  const treeNodes = useMemo(
    // eslint-disable-next-line react-hooks/exhaustive-deps -- as factories de actions
    // são recriadas por render, mas só dependem de folders/somenteLeitura/canUpload.
    () =>
      buildKnowledgeNodes(
        searching ? filtered : docs,
        folders,
        openIds,
        searching,
        folderActions,
        docActions,
        abrindo,
      ),
    [docs, folders, openIds, query, somenteLeitura, canUpload, abrindo],
  );

  // Buscando, a árvore fica toda aberta (o prune já limitou ao que casa).
  const effectiveOpenIds = searching
    ? new Set(folders.map((f) => KFOLDER(f.id)))
    : openIds;

  /** Itens de menu compartilhados entre ⋮ e clique direito (mesmas ações). */
  const actionMenuItems = (actions: ArtifactRowAction[]) =>
    actions.map((action) => (
      <ContextMenuItem
        key={action.id}
        variant={action.tone === "destructive" ? "destructive" : "default"}
        onSelect={action.onSelect}
      >
        {action.icon}
        {action.label}
      </ContextMenuItem>
    ));

  /** Menu de contexto por nó da árvore: pasta e doc reusam as ações do ⋮. */
  const renderNodeContextMenu = (node: TreeNode) => {
    if (node.kind === "folder") {
      return actionMenuItems(folderActions(node.source as KnowledgeFolder));
    }
    if (node.kind === "file") return actionMenuItems(docActions(node.source as KnowledgeDoc));
    return null;
  };

  /** Itens do menu das áreas vazias (árvore e grid). */
  const backgroundMenuItems = canUpload ? (
    <>
      <ContextMenuItem onSelect={() => setCreating({ name: "" })}>
        <FolderPlus className="size-3.5" />
        Novo dossiê
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => fileInputRef.current?.click()}>
        <Upload className="size-3.5" />
        Enviar arquivo
      </ContextMenuItem>
    </>
  ) : null;

  /** O texto do miolo quando não há o que listar. Carregando e erro são estados
      DIFERENTES de "vazio": uma árvore vazia por falha de rede diz à pessoa que o
      acervo foi apagado, que é a pior leitura possível. */
  const avisoDoAcervo = loading
    ? "Carregando o acervo…"
    : error
      ? `Não foi possível carregar o acervo: ${error}`
      : null;

  return (
    <>
      <Moldura
        header={header}
        arvoreLabel="Dossiês do acervo"
        menu={backgroundMenuItems}
        trilha={
          /* Dossiês, o dossiê aberto e o documento aberto. O primeiro passo volta à
             grade de dossiês, o segundo à grade do dossiê. */
          <Trilha
            passos={[
              {
                rotulo: plural(dossiesDaGrade.length, "dossiê", "dossiês"),
                onClick: () => {
                  setActiveFolderId(null);
                  setSelectedId(null);
                },
              },
              ...(pastaAberta
                ? [{ rotulo: pastaAberta.label, onClick: () => setSelectedId(null) }]
                : []),
              ...(selected ? [{ rotulo: selected.name }] : []),
            ]}
          />
        }
        arvore={
          <>
            <ShelfCommandRow
              className="mb-1"
              // Sem curadoria o botão sai da linha (não fica desabilitado).
              onUpload={canUpload ? () => fileInputRef.current?.click() : undefined}
              onNewFolder={canUpload ? () => setCreating({ name: "" }) : undefined}
              sorts={KNOWLEDGE_SORTS}
              sort={sort}
              // Arrow, e não `setSort` direto: o `SetStateAction` do setter faria o
              // genérico da linha inferir `string` no lugar de `KnowledgeSort`.
              onSort={(id) => setSort(id)}
            />
            {avisoDoAcervo ? (
              <p className="px-3 py-6 text-small text-muted-foreground">{avisoDoAcervo}</p>
            ) : (
              <ArtifactTree
                nodes={treeNodes}
                mode="navigate"
                size="sm"
                openIds={effectiveOpenIds}
                onToggleOpen={toggleFolder}
                selectedId={
                  selected
                    ? KDOC(selected.category, selected.id)
                    : activeFolderId
                      ? KFOLDER(activeFolderId)
                      : undefined
                }
                onActivate={(node: TreeNode) => {
                  if (node.kind === "file") {
                    void abrirDoc(node.source as KnowledgeDoc);
                    return;
                  }
                  /* Clicar numa pasta a ABRE no conteúdo (e a torna alvo de uploads);
                     clicar de novo na mesma volta para a grade de dossiês. A árvore
                     chama isto depois de `toggleFolder`, e `openIds` é o de antes do
                     clique: a pasta fechada que se abre fica aberta no conteúdo também. */
                  const id = (node.source as KnowledgeFolder).id;
                  const abrindoPasta = !effectiveOpenIds.has(node.id);
                  setActiveFolderId((prev) => (prev === id && !abrindoPasta ? null : id));
                  setSelectedId(null);
                }}
                renderContextMenu={renderNodeContextMenu}
                nodeDragData={(node) =>
                  node.kind === "file" ? (node.source as KnowledgeDoc).id : undefined
                }
                onNodeDrop={(node, docId) => {
                  const doc = docs.find((d) => d.id === docId);
                  if (doc) void moveDocTo(doc, (node.source as KnowledgeFolder).id);
                }}
              />
            )}
          </>
        }
      >
        <div
          className="relative flex min-h-0 min-w-0 flex-1 flex-col"
          {...(canUpload ? dropHandlers : {})}
        >
          {isDragging && (
            <div className="pointer-events-none absolute inset-3 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-accent bg-accent/5">
              <div className="flex items-center gap-2 text-sm text-accent-foreground">
                <FolderUp className="size-4" />
                Solte os arquivos aqui
              </div>
            </div>
          )}
          {canUpload && (
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={UPLOAD_ACCEPT}
              className="hidden"
              aria-label="Enviar arquivo"
              onChange={handleFileInput}
            />
          )}
          {selected ? (
            <KnowledgeDocPanel
              doc={selected}
              usedBy={agentsUsing?.(selected.id) ?? usedBy?.(selected.id)}
              folders={rootFolders.map((folder) => ({
                id: folder.id,
                label: folder.label,
              }))}
              onDownload={() => void handleDownload(selected)}
              onClose={() => setSelectedId(null)}
              /* ⚠ `onSave` OMITIDO torna o painel inteiro leitura — é o contrato que o
                 docstring dele já promete. Omitimos nos dois casos em que gravar não
                 pode dar certo: sem curadoria (as sete rotas de escrita respondem 403)
                 e em dossiê do repositório (elas respondem 409). Antes o `onSave` ia
                 sempre e a edição de uma slice ingerida se perdia em silêncio. */
              onSave={
                canUpload && !somenteLeitura.has(selected.id)
                  ? (next) => void salvarDoPainel(selected, next)
                  : undefined
              }
            />
          ) : (
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <ScrollArea className="min-h-0 flex-1">
                  {/* Dois andares, como a estante de métodos: sem dossiê aberto, a
                      GRADE de dossiês; com um aberto, os documentos dele. A BUSCA
                      atravessa os dois andares: com termo digitado a lista volta a ser
                      plana, porque procurar é justamente não saber em qual dossiê está. */}
                  {avisoDoAcervo ? (
                    <p className={`p-6 py-12 text-center text-small text-muted-foreground ${SOB_A_TRILHA}`}>
                      {avisoDoAcervo}
                    </p>
                  ) : pastaAberta && !searching ? (
                    <div className={`flex flex-col gap-3 pt-6 ${SOB_A_TRILHA}`}>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="ml-4 w-fit"
                        onClick={() => setActiveFolderId(null)}
                      >
                        <ArrowLeft className="size-3.5" />
                        Voltar para dossiês
                      </Button>
                      {docsDaPastaAberta.length === 0 ? (
                        <p className="p-6 py-12 text-center text-small text-muted-foreground">
                          {canUpload && !somenteLeitura.has(pastaAberta.id)
                            ? "Dossiê vazio. Envie um arquivo para começar."
                            : "Dossiê vazio."}
                        </p>
                      ) : (
                        <ul>
                          {docsDaPastaAberta.map((doc) => (
                            <KnowledgeDocRow
                              key={doc.id}
                              doc={doc}
                              onOpen={(d) => void abrirDoc(d)}
                              // O slot da direita carrega a pasta em repouso; enquanto
                              // o corpo vem, ele carrega o aviso — sem prop nova.
                              categoryLabel={
                                abrindo === doc.id
                                  ? "Abrindo…"
                                  : folders.find((f) => f.id === doc.category)?.label
                              }
                              // As MESMAS ações da árvore (⋮ e clique direito): a linha
                              // e o nó são o mesmo documento.
                              actions={docActions(doc)}
                            />
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : searching ? (
                    /* Full bleed na horizontal (o respiro do texto vem do `px-6` de
                       cada linha, a mesma calha do título no header). */
                    <div className={`flex flex-col pt-6 ${SOB_A_TRILHA}`}>
                      {visible.length === 0 ? (
                        <p className="p-6 py-12 text-center text-small text-muted-foreground">
                          {canUpload
                            ? "Nenhum documento por aqui. Ajuste a busca ou envie um arquivo."
                            : "Nenhum documento por aqui. Ajuste a busca."}
                        </p>
                      ) : (
                        <ul>
                          {visible.map((doc) => (
                            <KnowledgeDocRow
                              key={doc.id}
                              doc={doc}
                              onOpen={(d) => void abrirDoc(d)}
                              categoryLabel={
                                abrindo === doc.id
                                  ? "Abrindo…"
                                  : folders.find((f) => f.id === doc.category)?.label
                              }
                              actions={docActions(doc)}
                            />
                          ))}
                        </ul>
                      )}
                    </div>
                  ) : (
                    <KnowledgeFolderCards
                      folders={dossiesDaGrade}
                      /* O mesmo diálogo do "Novo dossiê" da lateral: o card fantasma é
                         outro lugar para o mesmo gesto, não um segundo caminho de
                         criação. Some para quem não cura. */
                      onCreate={canUpload ? () => setCreating({ name: "" }) : undefined}
                      onOpen={(id) => {
                        setActiveFolderId(id);
                        setSelectedId(null);
                      }}
                    />
                  )}
                </ScrollArea>
              </ContextMenuTrigger>
              {backgroundMenuItems && (
                <ContextMenuContent className="w-48">{backgroundMenuItems}</ContextMenuContent>
              )}
            </ContextMenu>
          )}
        </div>
      </Moldura>

      {/* Criar dossiê (botão da árvore, clique direito ou card fantasma). */}
      <Dialog open={creating !== null} onOpenChange={(open) => !open && setCreating(null)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Novo dossiê</DialogTitle>
            <DialogDescription>
              O identificador vem do nome e não muda depois — renomear o dossiê mantém o
              endereço dele.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="kfolder-new-name">Nome do dossiê</Label>
            <Input
              id="kfolder-new-name"
              value={creating?.name ?? ""}
              autoFocus
              onChange={(e) =>
                setCreating((prev) => (prev ? { ...prev, name: e.target.value } : prev))
              }
              onKeyDown={(e) => e.key === "Enter" && void createFolder()}
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setCreating(null)}>
              Cancelar
            </Button>
            <Button
              disabled={!creating?.name.trim() || salvando}
              onClick={() => void createFolder()}
            >
              Criar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Renomear documento (⋮ Editar — só o nome). */}
      <Dialog
        open={renamingDoc !== null}
        onOpenChange={(open) => !open && setRenamingDoc(null)}
      >
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Editar documento</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="kdoc-rename">Nome do documento</Label>
            <Input
              id="kdoc-rename"
              value={renamingDoc?.name ?? ""}
              onChange={(e) =>
                setRenamingDoc((prev) => (prev ? { ...prev, name: e.target.value } : prev))
              }
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRenamingDoc(null)}>
              Cancelar
            </Button>
            <Button
              disabled={!renamingDoc?.name.trim() || salvando}
              onClick={() => {
                if (!renamingDoc) return;
                const alvo = docs.find((d) => d.id === renamingDoc.id);
                const nome = renamingDoc.name.trim();
                setRenamingDoc(null);
                if (alvo) void gravarDoc(alvo, { nome });
              }}
            >
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mover documento (⋮ Mover ou arrastar na árvore). */}
      <Dialog open={movingDoc !== null} onOpenChange={(open) => !open && setMovingDoc(null)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Mover documento</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="kdoc-move">Dossiê de destino</Label>
            {/* Um nível só, sem indentação: o dossiê não aninha, e recuar rótulos
                desenharia uma hierarquia que o banco não tem. */}
            <Select value={moveTarget} onValueChange={setMoveTarget}>
              <SelectTrigger id="kdoc-move" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {destinos.map((folder) => (
                  <SelectItem key={folder.id} value={folder.id}>
                    {folder.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setMovingDoc(null)}>
              Cancelar
            </Button>
            <Button
              disabled={salvando}
              onClick={() => {
                if (!movingDoc) return;
                const alvo = movingDoc;
                setMovingDoc(null);
                void moveDocTo(alvo, moveTarget);
              }}
            >
              Mover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Renomear dossiê (Editar do ⋮/clique direito). */}
      <Dialog open={renaming !== null} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Editar dossiê</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="kfolder-name">Nome do dossiê</Label>
            <Input
              id="kfolder-name"
              value={renaming?.label ?? ""}
              onChange={(e) =>
                setRenaming((prev) => (prev ? { ...prev, label: e.target.value } : prev))
              }
            />
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setRenaming(null)}>
              Cancelar
            </Button>
            <Button
              disabled={!renaming?.label.trim() || salvando}
              onClick={() => {
                if (!renaming) return;
                const slug = slugDaPasta(renaming.id);
                const nome = renaming.label.trim();
                setRenaming(null);
                void renomearDossie(slug, { name: nome });
              }}
            >
              Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* O 409 de uso: quem impede, NOMEADO (R25). Um toast aqui diria "está em uso por
          3" e deixaria a pessoa sem saber onde desfazer o vínculo. */}
      <Dialog open={bloqueio !== null} onOpenChange={(open) => !open && setBloqueio(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>&quot;{bloqueio?.o_que}&quot; está em uso</DialogTitle>
            <DialogDescription>
              Desfaça o vínculo nos agentes abaixo antes de apagar.
            </DialogDescription>
          </DialogHeader>
          <ul className="flex flex-col gap-1 text-sm">
            {(bloqueio?.quem ?? []).map((b) => (
              <li key={`${b.tipo}:${b.slug}`} className="text-foreground">
                {b.name}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button onClick={() => setBloqueio(null)}>Entendi</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
