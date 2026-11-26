import {
  File,
  FileSpreadsheet,
  FileText,
  FileType,
  Folder,
  FolderOpen,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Os slots de ícone das árvores do app, em `size-3.5`: a medida do chevron da
 * `ArtifactRow`. Toda árvore de coluna é `xs` desde 18/09 (usuário: os botões
 * das colunas são sempre `xs`). Entre 15/09 e 18/09 foram `sm`, porque em `xs`
 * a linha com ⋮ media 28px e a sem ⋮, 24px; o `xs` ganhou piso de 28px na
 * `ArtifactRow` e o motivo acabou. O `ArtifactTree` do DS é agnóstico —
 * quem decide o ícone é o adapter de cada tela — e por isso as MESMAS três
 * funções estavam copiadas no explorer de agentes e no de conhecimento, com as
 * mesmas classes. Uma árvore nova (a do compor) seria a terceira cópia; então
 * o idiom virou este módulo, e as cópias passaram a importá-lo.
 *
 * Fora daqui de propósito: a árvore de arquivos da SESSÃO
 * (`SquadFilesView`), cujo ícone de pasta é fixo e maior porque ela não guarda
 * estado de aberto/fechado. Igualá-la é mudança de visual naquela tela, não
 * deduplicação.
 */

/** Pasta que reflete o estado aberto — o galho de qualquer árvore navegável. */
export function folderIcon(open: boolean) {
  const Icon = open ? FolderOpen : Folder;
  return <Icon className="size-3.5 shrink-0 text-muted-foreground" />;
}

/** Folha: documento, arquivo, seção. */
export const leafIcon = <FileText className="size-3.5 shrink-0 text-muted-foreground" />;

/**
 * Ícone por FORMATO de arquivo — o vocabulário visual dos anexos, uma tabela só
 * para todas as superfícies que listam arquivo.
 *
 * Mora aqui (e não em `KnowledgeDocRow`, onde nasceu) porque quem precisa dele
 * agora são as ÁRVORES: a de dossiês já pintava pdf/xlsx pelo formato, e o
 * repertório do agente pintava tudo de pasta — o mesmo `.md` aparecia como pasta
 * num lugar e como documento no outro. As chaves são as de `KnowledgeDocType`, e
 * a seção Dossiês continua consumindo o mapa por lá.
 */
export const FILE_TYPE_ICONS: Record<string, LucideIcon> = {
  pdf: File,
  docx: FileType,
  xlsx: FileSpreadsheet,
  md: FileText,
  txt: FileText,
};

/**
 * Folha de árvore com o ícone do FORMATO. Aceita o nome do arquivo
 * ("Panorama Pix 2026.pdf") ou o tipo puro ("pdf"); formato sem entrada no mapa
 * cai no documento genérico, que é o que `leafIcon` já era.
 */
export function fileIcon(nameOrType: string) {
  const ext = nameOrType.split(".").pop()?.toLowerCase() ?? "";
  const Icon = FILE_TYPE_ICONS[ext] ?? FileText;
  return <Icon className="size-3.5 shrink-0 text-muted-foreground" />;
}

/** Estado de preenchimento de uma seção — o que uma árvore de FORMULÁRIO tem a
    dizer numa linha não é "isto é um arquivo", é "isto já está preenchido?". */
export type FillState = "vazio" | "parcial" | "cheio";

const COR_DO_ESTADO: Record<FillState, string> = {
  cheio: "bg-success",
  parcial: "bg-warning",
  vazio: "bg-muted-foreground/40",
};

const NOME_DO_ESTADO: Record<FillState, string> = {
  cheio: "preenchido",
  parcial: "parcialmente preenchido",
  vazio: "vazio",
};

/** Bullet de preenchimento. `title` e não `aria-label`: o nome acessível do
    item é o rótulo dele, e a cor sozinha não pode ser a única informação —
    quem passa o ponteiro lê o estado por extenso. */
export function fillBullet(state: FillState) {
  return (
    <span
      aria-hidden
      title={NOME_DO_ESTADO[state]}
      className={cn("size-2 shrink-0 rounded-full", COR_DO_ESTADO[state])}
    />
  );
}

/** Agente: a ilustração dele ocupa o lugar do ícone (é o que o identifica na
    lista — ver /canvas/library/agents). */
export function agentAvatarIcon(src: string) {
  return <img src={src} alt="" className="size-4 shrink-0 rounded-full bg-muted" />;
}
