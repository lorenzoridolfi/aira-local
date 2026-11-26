/**
 * PersonaExplorerModal — Modal com sidebar navegável de personas e painel principal com perfil.
 * A primeira entrada da sidebar é o próprio grupo (`GroupOverview`), e é nela que o
 * modal abre, a menos que `initialUserId` aponte uma persona. Ao clicar em um card de
 * persona, alterna o perfil exibido no painel principal.
 */

import { useState, useEffect, useMemo } from "react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from "@/components/shared/responsive-modal";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { IconButton } from "@aira/ui/components/icon-button";
import { Avatar, AvatarImage, AvatarFallback } from "@aira/ui/components/avatar";
import { Heading } from "@aira/ui/components/heading";
import { ChevronLeft, ChevronRight, Download, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { generateAvatar } from "@/lib/avatar";
import { exportPDF } from "@/lib/export-persona";
import { DestructiveConfirmDialog } from "@/components/shared/DestructiveConfirmDialog";
import { PersonaProfileSections } from "@/components/shared/PersonaProfileSections";
import type { PersonaProfile } from "@/features/users/types";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import { GroupOverview, type GroupPatch } from "./GroupOverview";
import { getGroupAudience, getGroupCount } from "./persona-card-helpers";

/** Seleção da sidebar que mostra o grupo em vez de uma persona. */
const GRUPO = "__grupo__";

/* ── Props ── */

interface PersonaExplorerModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cluster: PersonaGroup | null;
  /** Personas exibidas no sidebar. Se omitido, mostra lista vazia. */
  users?: PersonaProfile[];
  /** True enquanto a lista de personas do grupo ainda está sendo buscada.
   *  Enquanto isso o painel exibe "Carregando personas…" em vez do vazio. */
  loading?: boolean;
  /** Persona pré-selecionada ao abrir o modal. */
  initialUserId?: string;
  /** Callback to delete a single persona. When provided, a trash icon appears in the profile header. */
  onDeletePersona?: (personaId: string) => Promise<void>;
  /** False oculta o "Baixar" do perfil (usuário com Personas em modo leitura). */
  canDownload?: boolean;
  /** Grava nome e tag do grupo. Sem ele, a vista do grupo é só leitura. */
  onUpdateGroup?: (patch: GroupPatch) => Promise<void>;
  /** Exclui o grupo (quem chama confirma). Sem ele, a lixeira não aparece na vista do grupo. */
  onDeleteGroup?: () => void;
  /** Baixa o PDF do grupo. Sem ele, o botão não aparece na vista do grupo. */
  onDownloadGroup?: () => void;
}

/* ── Sidebar: entrada do grupo ── */

function GroupMiniCard({
  cluster,
  active,
  collapsed,
  onClick,
}: {
  cluster: PersonaGroup;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
}) {
  const audience = getGroupAudience(cluster);
  const count = getGroupCount(cluster);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Grupo ${cluster.label}`}
      aria-current={active ? "true" : undefined}
      className={cn(
        "group flex items-center w-full rounded-lg text-left overflow-hidden",
        "py-2 sm:py-2.5",
        // Recolhido, o gap sai junto com a largura do rótulo: os dois somados
        // empurravam o avatar para a esquerda do trilho de 64px.
        collapsed
          ? "px-2 justify-center gap-0"
          : "px-2 sm:px-3 justify-center sm:justify-start gap-2.5",
        "transition-all duration-300 ease-out",
        active
          ? "opacity-100 text-accent-foreground font-medium"
          : "opacity-70 hover:opacity-100 text-foreground hover:bg-accent/10",
      )}
    >
      <span className="shrink-0 inline-flex items-center justify-center rounded-full bg-muted/50 h-9 w-9 sm:h-8 sm:w-8">
        <Users className="size-4 text-muted-foreground" />
      </span>
      <div
        className={cn(
          "min-w-0 overflow-hidden whitespace-nowrap hidden sm:block",
          "transition-opacity duration-300 ease-out",
          collapsed ? "opacity-0 w-0 flex-none" : "opacity-100 flex-1",
        )}
      >
        <p className="text-xs font-medium truncate">{cluster.label}</p>
        <p className="text-[10px] text-muted-foreground truncate">
          {audience ? `${audience} · ` : ""}{count} {count === 1 ? "persona" : "personas"}
        </p>
      </div>
    </button>
  );
}

/* ── Sidebar card ── */

function PersonaMiniCard({
  user,
  active,
  collapsed,
  onClick,
}: {
  user: PersonaProfile;
  active: boolean;
  collapsed: boolean;
  onClick: () => void;
}) {
  const initials = user.nome.split(" ").map((n) => n[0]).slice(0, 2).join("");

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={user.nome}
      className={cn(
        "group flex items-center w-full rounded-lg text-left overflow-hidden",
        "py-2 sm:py-2.5",
        // Padding/justify sincronizados com o collapse pra evitar snap.
        // Recolhido, o gap sai junto com a largura do rótulo: os dois somados
        // empurravam o avatar para a esquerda do trilho de 64px.
        collapsed
          ? "px-2 justify-center gap-0"
          : "px-2 sm:px-3 justify-center sm:justify-start gap-2.5",
        "transition-all duration-300 ease-out",
        active
          ? "opacity-100 text-accent-foreground font-medium"
          : "opacity-70 hover:opacity-100 text-foreground hover:bg-accent/10",
      )}
    >
      <Avatar
        className={cn(
          "shrink-0 bg-muted/50 h-9 w-9 sm:h-8 sm:w-8 transition-[filter] duration-300 ease-out",
          !active && "grayscale group-hover:grayscale-0",
        )}
      >
        <AvatarImage
          src={generateAvatar({ seed: user.nome, sexo: user.sexo as "Feminino" | "Masculino", idade: user.idade })}
          alt={user.nome}
        />
        <AvatarFallback className="text-[10px] font-bold">{initials}</AvatarFallback>
      </Avatar>
      {/* Label — opacity sincronizada com width do aside (mesmo duration/ease).
          flex-1 + overflow-hidden absorve a redução de largura sem snap;
          whitespace-nowrap evita reflow do texto durante a transição. */}
      <div
        className={cn(
          "min-w-0 overflow-hidden whitespace-nowrap hidden sm:block",
          "transition-opacity duration-300 ease-out",
          collapsed ? "opacity-0 w-0 flex-none" : "opacity-100 flex-1",
        )}
      >
        <p className="text-xs font-medium truncate">{user.nome}</p>
        <p className="text-[10px] text-muted-foreground truncate">{user.profissao} · {user.idade} anos</p>
      </div>
    </button>
  );
}

/* ── Ações do canto: as mesmas no perfil e na vista do grupo ── */

function AcoesDoTopo({
  onDelete,
  onDownload,
  deleteLabel = "Excluir",
  downloadLabel = "Baixar",
}: {
  onDelete?: () => void;
  onDownload?: () => void;
  deleteLabel?: string;
  downloadLabel?: string;
}) {
  if (!onDelete && !onDownload) return null;
  return (
    <div className="absolute top-3 right-12 flex items-center gap-1">
      {onDelete && (
        <IconButton
          label={deleteLabel}
          variant="ghost"
          size="sm"
          tooltipSide="bottom"
          onClick={onDelete}
          className="text-muted-foreground hover:text-destructive"
        >
          <Trash2 className="size-4" />
        </IconButton>
      )}
      {onDownload && (
        <IconButton
          label={downloadLabel}
          variant="ghost"
          size="sm"
          tooltipSide="bottom"
          onClick={onDownload}
        >
          <Download className="size-4" />
        </IconButton>
      )}
    </div>
  );
}

/* ── Profile content (reused from UserDialogModal pattern) ── */

function ProfileContent({
  user,
  onDelete,
  canDownload,
}: {
  user: PersonaProfile;
  onDelete?: () => void;
  canDownload: boolean;
}) {
  return (
    <div className="relative px-12 pt-5 pb-20 flex flex-col gap-6" data-persona>
      <AcoesDoTopo onDelete={onDelete} onDownload={canDownload ? () => exportPDF(user) : undefined} />

      {/* Header */}
      <div className="flex items-center gap-4">
        <Avatar className="h-14 w-14 bg-muted/50 ring-2 ring-border shrink-0">
          <AvatarImage
            src={generateAvatar({ seed: user.nome, sexo: user.sexo as "Feminino" | "Masculino", idade: user.idade })}
            alt={user.nome}
          />
          <AvatarFallback>{user.nome.split(" ").map((n) => n[0]).slice(0, 2).join("")}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <Heading variant="h5" as="h2" className="truncate">{user.nome}</Heading>
          <p className="text-sm text-muted-foreground truncate">{user.profissao} · {user.idade} anos · {user.cidade}</p>
          {user.fraseAxioma && (
            <p className="mt-1.5 text-xs text-muted-foreground leading-snug">&ldquo;{user.fraseAxioma}&rdquo;</p>
          )}
        </div>
      </div>

      {/* Resumo */}
      <p className="text-sm text-muted-foreground leading-relaxed">{user.resumo}</p>

      {/* Sections */}
      <PersonaProfileSections user={user} />
    </div>
  );
}

/* ── Modal ── */

export function PersonaExplorerModal({ open, onOpenChange, cluster, users, loading = false, initialUserId, onDeletePersona, canDownload = true, onUpdateGroup, onDeleteGroup, onDownloadGroup }: PersonaExplorerModalProps) {
  const sidebarUsers = useMemo(() => users ?? [], [users]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  // Collapse desktop-only — em <sm a sidebar já vive em modo compacto via
  // breakpoints. Default colapsado: entrada do modal prioriza o perfil; lista
  // expande sob demanda. Anima width + opacity do label + padding sincronizados.
  const [collapsed, setCollapsed] = useState(true);
  const [deletingPersona, setDeletingPersona] = useState<PersonaProfile | null>(null);

  // Ao fechar, reseta o estado interno pra não compor nenhuma persona: sem isso
  // o `selectedUserId` persistia e o perfil da abertura anterior reaparecia ao
  // reabrir (inclusive de outro grupo).
  useEffect(() => {
    if (!open) {
      setSelectedUserId(null);
      setCollapsed(true);
    }
  }, [open]);

  // Abre no grupo. Só depende da abertura e do id do grupo: a lista de personas
  // chega depois (e muda ao excluir uma), e reagir a ela devolveria a seleção ao
  // grupo no meio da navegação.
  const clusterId = cluster?.id;
  useEffect(() => {
    if (open && initialUserId == null) setSelectedUserId(GRUPO);
  }, [open, clusterId, initialUserId]);

  // Com persona pedida na abertura (ex.: /personas/selection), ela ganha do grupo
  // assim que a lista a contiver.
  useEffect(() => {
    if (!open || initialUserId == null) return;
    if (sidebarUsers.some((u) => u.id === initialUserId)) setSelectedUserId(initialUserId);
  }, [open, initialUserId, sidebarUsers]);

  // O perfil completo já vem na própria lista do grupo (GET /personas/grupos/
  // {id}/personas usa a mesma projeção `detalhe()` do GET /personas/{id}), então
  // basta selecionar da lista — sem requisição extra por persona.
  const selectedUser = selectedUserId !== null
    ? (sidebarUsers.find((u) => u.id === selectedUserId) ?? null)
    : null;

  // Área principal: o perfil selecionado, o loading da transição ou o vazio.
  const renderPerfil = () => {
    if (selectedUserId === GRUPO && cluster) {
      return (
        <GroupOverview
          cluster={cluster}
          personaCount={sidebarUsers.length || getGroupCount(cluster)}
          onUpdate={onUpdateGroup}
          personas={sidebarUsers}
          onOpenPersona={setSelectedUserId}
          actions={
            <AcoesDoTopo
              onDelete={onDeleteGroup}
              onDownload={canDownload ? onDownloadGroup : undefined}
              deleteLabel="Excluir grupo"
              downloadLabel="Baixar grupo"
            />
          }
        />
      );
    }
    if (selectedUser) {
      return (
        <ProfileContent
          user={selectedUser}
          onDelete={onDeletePersona ? () => setDeletingPersona(selectedUser) : undefined}
          canDownload={canDownload}
        />
      );
    }
    if (loading || sidebarUsers.length > 0) {
      return (
        // Lista ainda buscando, ou já carregada mas a seleção inicial
        // ainda não resolveu (transição) → estado de loading.
        <div className="flex items-center justify-center h-full py-20">
          <p className="text-sm text-muted-foreground animate-pulse">Carregando personas…</p>
        </div>
      );
    }
    return (
      // Só cai aqui quando a busca terminou e o grupo não tem personas.
      <div className="flex items-center justify-center h-full py-20">
        <p className="text-sm text-muted-foreground">Nenhuma persona neste grupo.</p>
      </div>
    );
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} mobileDirection="right" data-persona-modal='true'>
      <ResponsiveDialogContent
        className="max-w-[1000px] sm:max-w-[1000px] h-[90vh] max-h-[90vh] flex overflow-hidden gap-0 p-0 [&>button]:bg-white/20 [&>button]:rounded-full [&>button]:hover:!bg-white/30"
        mobileClassName="!w-full !max-w-none sm:!max-w-none !flex-row gap-0 p-0 overflow-hidden"
        // Evita o tooltip do IconButton de collapse aparecer no open — o Radix
        // Dialog auto-foca o primeiro focusable (que é o toggle), e tooltips do
        // DS abrem no focus. preventDefault desabilita o auto-focus; o trap de
        // foco do Radix continua ativo pra captura por tecla.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <ResponsiveDialogTitle className="sr-only">{cluster?.label ?? "Personas"}</ResponsiveDialogTitle>

        {/* Sidebar — anima width, label opacity e padding com mesmo timing
            (duration-300 ease-out) pra eliminar o jank. Mobile fica fixo em
            64px (compact); desktop alterna 64 ↔ 260 via collapse local. */}
        <aside
          aria-label="Lista de personas"
          className={cn(
            "shrink-0 border-r border-border bg-transparent flex flex-col overflow-hidden",
            "transition-[width] duration-300 ease-out",
            collapsed ? "w-[64px]" : "w-[64px] sm:w-[260px]",
          )}
        >
          {/* Header desktop-only — contagem fade + IconButton toggle. */}
          <div className="hidden sm:flex items-center gap-2 px-3 pt-5 pb-3 border-b border-border">
            <span
              className={cn(
                "text-xs font-semibold text-foreground tabular-nums whitespace-nowrap flex-1 overflow-hidden",
                "transition-opacity duration-300 ease-out",
                collapsed ? "opacity-0" : "opacity-100",
              )}
            >
              {sidebarUsers.length} Personas
            </span>
            <IconButton
              label={collapsed ? "Expandir" : "Recolher"}
              variant="ghost"
              size="xs"
              tooltipSide="right"
              onClick={() => setCollapsed((c) => !c)}
              aria-expanded={!collapsed}
            >
              {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
            </IconButton>
          </div>
          <ScrollArea className="flex-1 h-0 min-h-0 w-full [&>[data-radix-scroll-area-viewport]>div]:!block">
            <div
              className={cn(
                "p-2 w-full flex flex-col gap-1 sm:gap-0.5",
                collapsed ? "items-center" : "items-center sm:items-stretch",
              )}
            >
              {cluster && (
                <GroupMiniCard
                  cluster={cluster}
                  active={selectedUserId === GRUPO}
                  collapsed={collapsed}
                  onClick={() => setSelectedUserId(GRUPO)}
                />
              )}
              {/* Na vista do grupo, com a coluna recolhida, os rostos repetiriam os
                  cards: ela mostra só o grupo. Aberta, ou com uma persona aberta, a
                  lista aparece inteira. */}
              {!(selectedUserId === GRUPO && collapsed) && sidebarUsers.map((user) => (
                <PersonaMiniCard
                  key={user.id}
                  user={user}
                  active={selectedUserId === user.id}
                  collapsed={collapsed}
                  onClick={() => setSelectedUserId(user.id)}
                />
              ))}
            </div>
          </ScrollArea>
        </aside>

        {/* Main profile area */}
        <div className="flex-1 min-w-0 flex flex-col overflow-hidden" data-persona-content>
          <ScrollArea className="flex-1 h-0 min-h-0 w-full [&>[data-radix-scroll-area-viewport]>div]:!block">
            <div className="w-full">
              {renderPerfil()}
            </div>
          </ScrollArea>
        </div>
      </ResponsiveDialogContent>

      <DestructiveConfirmDialog
        open={!!deletingPersona}
        onOpenChange={(open) => { if (!open) setDeletingPersona(null); }}
        title="Excluir persona?"
        description={
          <>
            <strong>{deletingPersona?.nome}</strong> será removida permanentemente da lista.
          </>
        }
        onConfirm={async () => {
          if (!deletingPersona || !onDeletePersona) return;
          await onDeletePersona(deletingPersona.id);
          const currentIndex = sidebarUsers.findIndex((u) => u.id === deletingPersona.id);
          const remaining = sidebarUsers.filter((u) => u.id !== deletingPersona.id);
          if (remaining.length === 0) {
            onOpenChange(false);
          } else {
            const nextIndex = Math.min(currentIndex, remaining.length - 1);
            setSelectedUserId(remaining[nextIndex].id);
          }
          toast.success("Persona excluída");
          setDeletingPersona(null);
        }}
      />
    </ResponsiveDialog>
  );
}
