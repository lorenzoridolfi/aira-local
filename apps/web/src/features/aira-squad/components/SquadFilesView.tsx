/**
 * SquadFilesView — a aba Arquivos da janela da sessão (spec `2026-10-23-arquivos`
 * §4.1): a coluna com a árvore à esquerda e o arquivo aberto à direita, no
 * `JanelaComArvore` das peças compartilhadas, sem a linha do título, porque a barra
 * das abas da janela já está por cima; o recolher da coluna mora na barra do arquivo.
 *
 * O output é POR FASE (modelo crew_v1), então a árvore espelha a sessão: o entregável
 * no topo, as fases do processo numa pasta e os anexos noutra, tudo em `xs` com o
 * ícone pelo formato (`fileIcon`), como toda árvore de coluna. As fases chegam ao vivo
 * via SSE; a árvore atualiza conforme completam. Clicar num arquivo abre o markdown à
 * direita, formatado, com Visualizar · Código no meio da barra. Fica montada nas três
 * abas (`SquadSessionCanvas`), para a seleção e as pastas abertas não se perderem.
 *
 * Até 23/10 a árvore deslizava pelo `CanvasTreePane` e o entregável entrava como slot;
 * antes disso era a lista plana de cards (PhaseTimeline). Ver .tasks/aira-squad/16 (P4).
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Box,
  ClipboardPen,
  Clock,
  FileText,
  FolderDown,
  FolderInput,
  LibraryBig,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Pause,
  Shapes,
} from "lucide-react";
import { IconButton } from "@aira/ui/components/icon-button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import type { ArtifactRowAction } from "@aira/ui/components/artifact-row";
import { ArtifactTree, toggleOpen, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import { BarraDoArquivo } from "@/components/shared/arquivos/BarraDoArquivo";
import { baixarBlob } from "@/components/shared/arquivos/baixar";
import { JanelaComArvore } from "@/components/shared/arquivos/CanvasComJanela";
import { AlternadorDeVista, CorpoDeTexto, type Vista } from "@/components/shared/arquivos/CorpoDeTexto";
import { fileIcon, folderIcon } from "@/components/shared/tree-icons";
import { attachmentLabel, type AttachmentRef } from "@/features/workspaces/components/attachments/types";
import { NativeSelect } from "@aira/ui/components/native-select";
import {
  faseRefeita,
  type SquadDeliverable,
  type SquadPhase,
  type SquadPhaseVersion,
  type SquadPlan,
  type SquadProgress,
} from "../lib/squad-engine";
import type { EstadoDoAnexo } from "../lib/anexos-da-sessao";
import { sessionActivity, type MomentoParado } from "../lib/session-activity";
import { ProcessingText } from "./ProcessingText";
import { deliverableToMarkdown } from "../lib/readout-markdown";
import { buildZip } from "../lib/zip";
import { slugify as baseSlug } from "@/lib/slugify";
import { cn } from "@/lib/utils";

/** "Explorar o Desafio" → "explorar-o-desafio" (nome de arquivo pro download). */
function slugify(s: string): string {
  return baseSlug(s) || "arquivo";
}

/** Um arquivo na árvore: aponta para o artefato de uma fase, OU para o
    entregável final markdown (phase = null, md preenchido). */
interface FileNode {
  key: string;
  label: string;
  filename: string;
  phase: SquadPhase | null;
  md?: string;
}

// Ids estáveis dos nós estruturais da árvore (as pastas nascem abertas).
const PHASES_ID = "__phases__";
const NEXT_ID = "__next__";
const ANEXOS_ID = "__anexos__";

/** Ícone do anexo por tipo: o arquivo pelo formato, o resto pela família do chip do
    compositor. O que não chega aos agentes fica apagado. */
const ATTACH_ICONS = {
  quali: ClipboardPen,
  space: Box,
  knowledge: LibraryBig,
  "deliverable-artifact": Shapes,
} as const;

function iconeDoAnexo(a: AttachmentRef, apagado: boolean): ReactNode {
  let icone: ReactNode;
  if (a.kind === "file") {
    icone = fileIcon(a.name);
  } else {
    const Icon = ATTACH_ICONS[a.kind] ?? Paperclip;
    icone = <Icon className="size-3.5 shrink-0 text-muted-foreground" />;
  }
  return apagado ? <span className="inline-flex opacity-60">{icone}</span> : icone;
}

/** Guardar um anexo nos documentos do cliente (spec 2026-10-20-anexos §5.2). `pode` diz
    se há o texto em mãos: o anexo listado pelo servidor não traz o corpo. */
export interface GuardarAnexo {
  rotulo: string;
  pode: (a: AttachmentRef) => boolean;
  guardados: ReadonlySet<string>;
  onGuardar: (a: AttachmentRef) => void;
}

/** O que a linha diz do anexo que não chega aos agentes; o que chega não diz nada. */
const META_DO_ESTADO: Record<EstadoDoAnexo, string | null> = {
  chega: null,
  fora: "Não chega",
  recusado: "Não chegou",
};

const sempreChega = (): EstadoDoAnexo => "chega";

export function SquadFilesView({
  phases,
  deliverable,
  running,
  plan,
  progress,
  momento = null,
  error,
  title,
  attachments = [],
  estadoDoAnexo = sempreChega,
  guardarAnexo,
  focusPhaseId,
  versoesDaFase,
}: {
  phases: SquadPhase[];
  deliverable?: SquadDeliverable | null;
  running: boolean;
  /** Roteiro e fase corrente do stream. Sem arquivo ainda, viram o texto do andamento
      ("Fase 2 de 5 · Debate", "Escrevendo · 0:42") no lugar do "Iniciando…" fixo. */
  plan?: SquadPlan | null;
  progress?: SquadProgress | null;
  /** A sessão viva parada (pausada ou na fila): o estado diz isso, sem o "em andamento". */
  momento?: MomentoParado | null;
  error: string | null;
  /** O nome da sessão: dá nome ao zip e ao .md do entregável. */
  title?: string;
  /** Os anexos da sessão: os que vieram da home e, na sessão aberta do histórico, os que
      o servidor lista (spec 2026-10-20-anexos §5.1). */
  attachments?: AttachmentRef[];
  /** Se o anexo chega aos agentes (`estadoDoAnexo` de `lib/anexos-da-sessao`). */
  estadoDoAnexo?: (a: AttachmentRef) => EstadoDoAnexo;
  /** Ausente quando ninguém aqui pode guardar: sem cliente escolhido, ou sem quem edite
      o contexto dele. */
  guardarAnexo?: GuardarAnexo;
  /** Foco externo: seleciona a fase indicada (ex.: doc que um gate pausou para
      validar). Ao mudar, reengata o acompanhamento automático — o próximo
      evento do stream volta a seguir a fase mais recente. */
  focusPhaseId?: string | null;
  /** Lê as versões do documento de uma fase refeita (VER-03). Sem ele, a fase refeita
      mostra só a versão atual, sem seletor. */
  versoesDaFase?: (phaseId: string) => Promise<SquadPhaseVersion[]>;
}) {
  const rootLabel = title?.trim() || "Arquivos da sessão";
  const activity = sessionActivity(plan, progress, momento);
  const hasDeliverable = !!(deliverable?.html || deliverable?.data);

  // Com entregável, ELE é o nó "final" (.md) e a síntese markdown desce pras fases do
  // processo. Sem entregável, a síntese é o entregável final.
  const { topNode, phaseNodes } = useMemo(() => {
    const synthesis = phases.find((p) => p.primitive === "synthesis") ?? null;
    const steps = hasDeliverable ? phases : phases.filter((p) => p.primitive !== "synthesis");
    const phaseNodes: FileNode[] = steps.map((p, i) => {
      const nn = String(i + 1).padStart(2, "0");
      return {
        key: p.phase_id,
        label: faseRefeita(p) ? `${nn} · ${p.name} (v${p.version}).md` : `${nn} · ${p.name}.md`,
        filename: `${nn}-${slugify(p.name)}.md`,
        phase: p,
      };
    });
    let topNode: FileNode | null = null;
    if (hasDeliverable) {
      const md = deliverable!.data ? deliverableToMarkdown(deliverable!.data) : (synthesis?.text ?? "");
      topNode = {
        key: "__deliverable__",
        label: "Entregável final.md",
        filename: `${slugify(rootLabel)}.md`,
        phase: null,
        md,
      };
    } else if (synthesis) {
      topNode = {
        key: synthesis.phase_id,
        label: "Entregável final.md",
        filename: `${slugify(rootLabel)}.md`,
        phase: synthesis,
      };
    }
    return { topNode, phaseNodes };
  }, [phases, hasDeliverable, deliverable, rootLabel]);

  const allNodes = useMemo(() => (topNode ? [topNode, ...phaseNodes] : phaseNodes), [topNode, phaseNodes]);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [vista, setVista] = useState<Vista>("visualizar");
  const [abertas, setAbertas] = useState<ReadonlySet<string>>(() => new Set([PHASES_ID, ANEXOS_ID]));
  const userPicked = useRef(false);

  // Auto-seleção: rodando → fase mais recente (acompanha o stream); concluído →
  // entregável (senão a última fase). Para de mexer assim que o usuário clica.
  useEffect(() => {
    if (userPicked.current) return;
    if (allNodes.length === 0) {
      setSelectedKey(null);
      return;
    }
    const latestStep = phaseNodes[phaseNodes.length - 1] ?? null;
    const auto = running ? (latestStep?.key ?? topNode?.key ?? null) : (topNode?.key ?? latestStep?.key ?? null);
    setSelectedKey(auto);
  }, [allNodes, running, phaseNodes, topNode]);

  // Foco externo (gate): seleciona a fase pedida e solta o "userPicked" para a
  // auto-seleção voltar a acompanhar o stream depois que o foco sair. Declarado
  // DEPOIS da auto-seleção de propósito — no mesmo commit de render, o foco vence.
  useEffect(() => {
    if (!focusPhaseId) return;
    userPicked.current = false;
    setSelectedKey(focusPhaseId);
  }, [focusPhaseId]);

  const selected = allNodes.find((n) => n.key === selectedKey) ?? null;
  const versoes = useVersoesDaFase(selected?.phase ?? null, versoesDaFase);
  /* Uma versão anterior escolhida no seletor vale só para a fase em que foi escolhida e
     enquanto ela não for refeita de novo: trocar de arquivo ou chegar versão nova volta à
     atual, sem efeito para "zerar". */
  const [versaoEscolhida, setVersaoEscolhida] = useState<{ key: string; atual: number; version: number } | null>(null);
  const anterior =
    selected?.phase &&
    versaoEscolhida?.key === selected.key &&
    versaoEscolhida.atual === selected.phase.version
      ? (versoes.find((v) => v.version === versaoEscolhida.version && !v.atual) ?? null)
      : null;
  const textoDoSelecionado = anterior
    ? anterior.text
    : selected
      ? (selected.md ?? selected.phase?.text ?? "")
      : "";

  const select = (key: string) => {
    userPicked.current = true;
    setSelectedKey(key);
  };

  /* O anexo legível tem uma ação só, ir para os documentos do cliente, e o recusado
     também: contra o motor de hoje todo .md é recusado na sessão, e guardar na base é o
     caminho que já funciona (spec 2026-10-20-anexos §4). Não há Apagar: o anexo é da
     sessão, e tirá-lo da tela não o tiraria de lá. */
  const attachActions = (a: AttachmentRef): ArtifactRowAction[] =>
    guardarAnexo && estadoDoAnexo(a) !== "fora" && guardarAnexo.pode(a) && !guardarAnexo.guardados.has(a.id)
      ? [
          {
            id: "guardar",
            label: guardarAnexo.rotulo,
            icon: <FolderInput className="size-3.5" />,
            onSelect: () => guardarAnexo.onGuardar(a),
          },
        ]
      : [];
  const metaDoAnexo = (a: AttachmentRef) =>
    guardarAnexo?.guardados.has(a.id) ? "Nos documentos" : META_DO_ESTADO[estadoDoAnexo(a)];
  const estados = attachments.map((a) => estadoDoAnexo(a));
  const algumFora = estados.includes("fora");
  const recusados = estados.filter((e) => e === "recusado").length;

  // Árvore (ArtifactTree mode="navigate", xs): entregável no topo, a pasta "Fases do
  // processo" com as fases (e a linha viva "Próxima fase…", um nó sem `source`, enquanto
  // roda) e a pasta "Anexos", só quando há anexo.
  const treeNodes = useMemo<TreeNode[]>(() => {
    const nos: TreeNode[] = [];
    if (topNode) {
      nos.push({ id: topNode.key, name: topNode.label, kind: "file", icon: fileIcon(topNode.label), source: topNode });
    }
    if (phaseNodes.length > 0) {
      const filhos: TreeNode[] = phaseNodes.map((n) => ({
        id: n.key,
        name: n.label,
        kind: "file",
        icon: fileIcon(n.label),
        source: n,
      }));
      if (running) {
        filhos.push({
          id: NEXT_ID,
          name: "Próxima fase…",
          kind: "file",
          icon: <Loader2 className="size-3.5 shrink-0 animate-spin text-primary" />,
        });
      }
      nos.push({
        id: PHASES_ID,
        name: "Fases do processo",
        kind: "folder",
        icon: folderIcon(abertas.has(PHASES_ID)),
        meta: <span className="tabular-nums">{phaseNodes.length}</span>,
        children: filhos,
      });
    }
    if (attachments.length > 0) {
      nos.push({
        id: ANEXOS_ID,
        name: "Anexos",
        kind: "folder",
        icon: folderIcon(abertas.has(ANEXOS_ID)),
        meta: <span className="tabular-nums">{attachments.length}</span>,
        children: attachments.map((a, i) => ({
          id: `anexo:${a.id}`,
          name: attachmentLabel(a),
          kind: "file",
          icon: iconeDoAnexo(a, estados[i] !== "chega"),
          meta: metaDoAnexo(a) ?? undefined,
          actions: attachActions(a),
        })),
      });
    }
    return nos;
    // `estados`, `metaDoAnexo` e `attachActions` derivam de `attachments`, `estadoDoAnexo` e `guardarAnexo`.
  }, [topNode, phaseNodes, running, attachments, abertas, estadoDoAnexo, guardarAnexo]);

  // Baixa a pasta completa da sessão como .zip: o entregável final na raiz e
  // cada fase do processo numa subpasta "Fases do processo/".
  const downloadAll = () => {
    const entries: { name: string; content: string }[] = [];
    if (topNode) entries.push({ name: topNode.filename, content: topNode.md ?? topNode.phase?.text ?? "" });
    for (const n of phaseNodes) entries.push({ name: `Fases do processo/${n.filename}`, content: n.phase?.text ?? "" });
    if (entries.length === 0) return;
    baixarBlob(`${slugify(rootLabel)}.zip`, buildZip(entries));
  };

  const hasFiles = allNodes.length > 0;
  // Sessão sem nada (nem arquivos, nem anexos): não há coluna, o corpo inteiro é o estado.
  if (!hasFiles && attachments.length === 0) {
    return <EstadoDaSessao running={running} activity={activity} error={error} />;
  }

  const contagem = `${allNodes.length} ${allNodes.length === 1 ? "arquivo" : "arquivos"}`;

  return (
    <JanelaComArvore
      arvore={
        <ScrollArea className="min-h-0 flex-1">
          <nav className="flex flex-col gap-0.5 p-2">
            <div className="flex h-9 shrink-0 items-center justify-between pr-1 pl-2">
              <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                {!hasFiles && running && !activity.parada && (
                  <Loader2 className="size-3 shrink-0 animate-spin text-primary" />
                )}
                {hasFiles ? contagem : running ? activity.title : "Nenhum arquivo"}
              </span>
              {hasFiles && (
                <IconButton label="Baixar tudo (.zip)" size="xs" className="text-muted-foreground" onClick={downloadAll}>
                  <FolderDown />
                </IconButton>
              )}
            </div>

            <ArtifactTree
              nodes={treeNodes}
              mode="navigate"
              size="xs"
              selectedId={selectedKey ?? undefined}
              onActivate={(node) => {
                const fn = node.source as FileNode | undefined;
                if (fn) select(fn.key);
              }}
              openIds={abertas}
              onToggleOpen={(id) => setAbertas((s) => toggleOpen(s, id))}
            />

            {algumFora && (
              <p className="px-2 pt-1 text-caption text-muted-foreground">Por enquanto, só .md e .txt chegam aos agentes.</p>
            )}
            {recusados > 0 && (
              <p className="px-2 pt-1 text-caption text-muted-foreground">
                {recusados === 1
                  ? "1 anexo não chegou aos agentes desta sessão."
                  : `${recusados} anexos não chegaram aos agentes desta sessão.`}
              </p>
            )}
          </nav>
        </ScrollArea>
      }
      arquivo={(c) => {
        /* O recolher da coluna mora aqui, à esquerda da barra, porque a coluna não tem a
           linha do título: a barra das abas da janela já está por cima dela. */
        const alternar = (
          <IconButton
            label={c.arvoreFechada ? "Mostrar arquivos" : "Recolher arquivos"}
            size="xs"
            className="text-muted-foreground"
            onClick={c.arvoreFechada ? c.mostrarArvore : c.recolherArvore}
          >
            {c.arvoreFechada ? <PanelLeftOpen /> : <PanelLeftClose />}
          </IconButton>
        );
        if (!selected) {
          return (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex h-10 shrink-0 items-center border-b border-border px-3">{alternar}</div>
              {hasFiles ? (
                <div className="flex flex-1 items-center justify-center p-8 text-sm text-muted-foreground">
                  Selecione um arquivo na árvore.
                </div>
              ) : (
                <EstadoDaSessao running={running} activity={activity} error={error} />
              )}
            </div>
          );
        }
        const contribuidores = anterior ? [] : (selected.phase?.contributors ?? []);
        const fase = selected.phase;
        const nome = anterior && fase ? `${selected.label.replace(/ \(v\d+\)\.md$/, "")} (v${anterior.version}).md` : selected.label;
        const seletor =
          fase && faseRefeita(fase) && versoes.length > 1 ? (
            <NativeSelect
              aria-label="Versão do documento"
              className="h-7 text-xs"
              value={String(anterior?.version ?? fase.version)}
              onChange={(e) => {
                const version = Number(e.target.value);
                setVersaoEscolhida({ key: selected.key, atual: fase.version ?? 1, version });
              }}
            >
              {versoes.map((v) => (
                <option key={v.version} value={v.version}>
                  {v.atual ? `v${v.version} · atual` : `v${v.version}`}
                </option>
              ))}
            </NativeSelect>
          ) : null;
        return (
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <BarraDoArquivo
              nome={nome}
              inicio={alternar}
              estado={anterior ? { rotulo: "Versão anterior", tom: "andando" } : undefined}
              acoes={
                seletor || textoDoSelecionado.trim() ? (
                  <>
                    {seletor}
                    {textoDoSelecionado.trim() && <AlternadorDeVista vista={vista} onChange={setVista} />}
                  </>
                ) : null
              }
            />
            {contribuidores.length > 0 && (
              <p className="shrink-0 px-6 pt-4 text-xs text-muted-foreground">{contribuidores.join(" · ")}</p>
            )}
            <CorpoDeTexto nome={nome} texto={textoDoSelecionado} vista={vista} />
          </div>
        );
      }}
    />
  );
}

/** As versões do documento da fase aberta, quando ela foi refeita (VER-06): lidas uma vez
    por fase e versão atual; sem leitor, ou numa fase nunca refeita, nada. Falha de rede
    também é nada: a sala segue com a versão atual, que já está na tela. */
function useVersoesDaFase(
  fase: SquadPhase | null,
  ler?: (phaseId: string) => Promise<SquadPhaseVersion[]>,
): SquadPhaseVersion[] {
  const [lidas, setLidas] = useState<{ chave: string; versoes: SquadPhaseVersion[] } | null>(null);
  const chave = fase && faseRefeita(fase) && ler ? `${fase.phase_id}@${fase.version}` : null;
  useEffect(() => {
    if (!chave || !fase || !ler) return;
    let vivo = true;
    ler(fase.phase_id)
      .then((versoes) => {
        if (vivo) setLidas({ chave, versoes });
      })
      .catch(() => {
        if (vivo) setLidas({ chave, versoes: [] });
      });
    return () => {
      vivo = false;
    };
    // `fase` muda de identidade a cada frame do stream; a chave é o que importa.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave, ler]);
  return chave && lidas?.chave === chave ? lidas.versoes : [];
}

/** O estado no centro, sem moldura: o andamento enquanto roda, ou o vazio. */
function EstadoDaSessao({
  running,
  activity,
  error,
  className,
}: {
  running: boolean;
  activity: ReturnType<typeof sessionActivity>;
  error: string | null;
  className?: string;
}) {
  return (
    <div className={cn("flex h-full min-h-0 flex-1 items-center justify-center p-8", className)}>
      <div className="flex flex-col items-center gap-3 p-10 text-center" aria-live="polite">
        {running && activity.parada === "na-fila" ? (
          <Clock className="size-5 text-muted-foreground" />
        ) : running && activity.parada ? (
          <Pause className="size-5 text-muted-foreground" />
        ) : running ? (
          <Loader2 className="size-5 animate-spin text-primary" />
        ) : (
          <FileText className="size-5 text-muted-foreground" />
        )}
        <p className="text-sm font-medium text-foreground">
          {running && activity.parada
            ? activity.title
            : running
              ? <ProcessingText>{activity.title}</ProcessingText>
              : "Nenhum arquivo nesta sessão."}
        </p>
        {running && activity.detail && <p className="text-xs text-muted-foreground tabular-nums">{activity.detail}</p>}
        {error && <p className="max-w-xs text-xs text-muted-foreground">A sessão falhou: {error}</p>}
      </div>
    </div>
  );
}
