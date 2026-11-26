/**
 * UsersView.tsx — Página de personas sintéticas com perfil completo.
 * Sidebar (filtros + lista compacta) + Main (perfil detalhado em acordeões).
 */

import { useState, useMemo, useCallback, useEffect } from "react";
import { toast } from "sonner";
import { usePersonaEditing } from "@/hooks/use-persona-editing";
import { cn } from "@/lib/utils";

import { Loader2 } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { useIsMobile } from "@aira/ui/components/use-mobile";
import { PersonaDeleteDialogs } from "@/components/shared/PersonaDeleteDialogs";
import { Skeleton } from "@aira/ui/components/skeleton";

import { useNavigate } from "react-router";
import { useReview } from "@/providers/ReviewContext";
import { GroupQuestionsModal } from "./components/GroupQuestionsModal";
import { PersonaExplorerModal } from "@/features/synthetic-users/components/PersonaExplorerModal";
import { PersonaItemCard } from "@/features/synthetic-users/components/PersonaItemCard";
import { GroupHeader } from "@/features/review/components/GroupHeader";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { PageSidebarLayout } from "@/layouts/PageSidebarLayout";
import type { PersonaProfile } from "./types";
import { usePersonas } from "@/features/synthetic-users/hooks/use-personas";
import { usePersonaGruposContext } from "@/providers/PersonaGruposProvider";
import { personasApi } from "@/features/synthetic-users/services/personas-api";
import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";
import { PersonaEditModal } from "@/components/shared/PersonaEditModal";
import { PersonaSectionEditModal } from "@/components/shared/PersonaSectionEditModal";
import { MOBILE_CTA_CLEARANCE } from "@/lib/ui/spacing";

const PERSONAS_SKELETON_KEYS = Array.from({ length: 10 }, (_, i) => `persona-skeleton-${i}`);

/* ── Component ────────────────────────────────────────── */

export function UsersView() {
  const navigate = useNavigate();
  const { review, setReview } = useReview();
  const groups = review?.groups ?? [];
  const isMobile = useIsMobile();
  const { accessToken } = useAuth();
  // Mesmo escopo de cliente que o `usePersonas` usa na leitura desta tela — sem
  // ele as mutações saem no tenant de origem do usuário MJV.
  const { customerHeaders } = useTenantScope();
  // O grupo ativo é o grupo recém-gerado (review.groups[0]). Seu id é o UUID
  // real do backend (gravado em ReviewAttributesView após criarGrupo), o que
  // permite filtrar as personas no servidor por grupo_id.
  const activeGroupId = groups[0]?.id;
  const { personas: allPersonas, loading: loadingPersonas, refetch: refetchPersonas } = usePersonas(activeGroupId);
  const { grupos: apiGrupos } = usePersonaGruposContext();

  // Enquanto as personas do grupo ativo estão sendo buscadas no servidor,
  // exibimos um skeleton no lugar dos grupos e ocultamos o subtítulo de
  // seleção — evita mostrar "0 perfis selecionados" e o empty state
  // ("Arraste personas para este grupo") antes de os dados chegarem.
  const isLoadingPersonas = Boolean(activeGroupId) && loadingPersonas;

  // usePersonas(activeGroupId) já retorna apenas as personas do grupo ativo via
  // GET /personas/grupos/{id}/personas. Sem grupo ativo, não exibimos nada —
  // nunca caímos no fallback (perigoso) de mostrar todas as personas.
  const relevantUsers = useMemo(
    () => (activeGroupId ? allPersonas ?? [] : []),
    [activeGroupId, allPersonas],
  );

  const [users, setUsers] = useState<PersonaProfile[]>(relevantUsers);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set(relevantUsers.map((u) => u.id)));
  const [viewingUser, setViewingUser] = useState<PersonaProfile | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (relevantUsers.length > 0 && users.length === 0) {
      setUsers(relevantUsers);
      setSelectedIds(new Set(relevantUsers.map((u) => u.id)));
    }
  }, [relevantUsers, users.length]);

  const pe = usePersonaEditing({ users, setUsers, viewingUser });

  const resolvedGroups = useMemo(
    () => groups.length > 1 ? groups : [{ id: groups[0]?.id ?? "default", label: groups[0]?.label ?? "Grupo 1", description: groups[0]?.description }],
    [groups]
  );

  const buildGroupUserMap = useCallback((personas: PersonaProfile[], gIds: string[]) => {
    const map: Record<string, string[]> = {};
    for (const gId of gIds) map[gId] = [];
    personas.forEach((u, i) => {
      const matched = u.clusterId && gIds.includes(u.clusterId) ? u.clusterId : gIds[i % gIds.length];
      map[matched].push(u.id);
    });
    return map;
  }, []);

  const [groupUserMap, setGroupUserMap] = useState<Record<string, string[]>>(() =>
    buildGroupUserMap(relevantUsers, resolvedGroups.map((g) => g.id))
  );

  useEffect(() => {
    if (relevantUsers.length > 0 && Object.values(groupUserMap).flat().length === 0) {
      setGroupUserMap(buildGroupUserMap(relevantUsers, resolvedGroups.map((g) => g.id)));
    }
  }, [relevantUsers, resolvedGroups, groupUserMap, buildGroupUserMap]);

  const [dragOverGroupId, setDragOverGroupId] = useState<string | null>(null);

  const handleDragStart = (e: React.DragEvent, userId: string, sourceGroupId: string) => {
    e.dataTransfer.setData("text/plain", JSON.stringify({ userId, sourceGroupId }));
    e.dataTransfer.effectAllowed = "move";
  };

  const handleDrop = (e: React.DragEvent, targetGroupId: string) => {
    e.preventDefault();
    setDragOverGroupId(null);
    try {
      const { userId, sourceGroupId } = JSON.parse(e.dataTransfer.getData("text/plain"));
      if (sourceGroupId === targetGroupId) return;
      setGroupUserMap((prev) => {
        const next = { ...prev };
        next[sourceGroupId] = (next[sourceGroupId] ?? []).filter((id) => id !== userId);
        if (!(next[targetGroupId] ?? []).includes(userId)) {
          next[targetGroupId] = [...(next[targetGroupId] ?? []), userId];
        }
        return next;
      });
    } catch { /* ignore invalid drag data */ }
  };

  const handleDragOver = (e: React.DragEvent, groupId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverGroupId !== groupId) setDragOverGroupId(groupId);
  };

  const handleDragLeave = (e: React.DragEvent, groupId: string) => {
    // Only clear if leaving the group container (not entering a child)
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      if (dragOverGroupId === groupId) setDragOverGroupId(null);
    }
  };

  const hasMultipleGroups = resolvedGroups.length > 1;
  // Drag-and-drop entre grupos só existe com mais de um grupo e fora do mobile.
  // Resolvido uma única vez: o render de cada grupo/card apenas consulta o flag.
  const enableDrag = hasMultipleGroups && !isMobile;

  /** Handlers de drop do container de um grupo — ausentes quando o drag está off. */
  const getGroupDragProps = (
    groupId: string,
  ): Pick<React.HTMLAttributes<HTMLDivElement>, "onDragOver" | "onDragLeave" | "onDrop"> =>
    enableDrag
      ? {
          onDragOver: (e) => handleDragOver(e, groupId),
          onDragLeave: (e) => handleDragLeave(e, groupId),
          onDrop: (e) => handleDrop(e, groupId),
        }
      : {};

  const emptyGroupMessage = isMobile
    ? "Use o desktop para reorganizar personas entre grupos"
    : "Arraste personas para este grupo";

  // Questions modal state
  const [questionsGroupId, setQuestionsGroupId] = useState<string | null>(null);
  const questionsGroup = questionsGroupId ? resolvedGroups.find((g) => g.id === questionsGroupId) : null;

  // Fallback de questions usado quando o grupo ainda não tem
  // questions definido em review.groups[i].questions.
  const FALLBACK_QUESTIONS: readonly string[] = [
    "Qual a sua principal motivação de compra?",
    "Com que frequência você utiliza produtos similares?",
    "Quais canais de comunicação você mais utiliza?",
    "O que mais influencia sua decisão de compra?",
    "Como você avalia sua experiência com marcas concorrentes?",
    "Qual o principal problema que você gostaria de resolver?",
  ];

  const handleQuestionsChange = (groupId: string, newQuestions: string[]) => {
    if (!review) return;
    setReview({
      ...review,
      groups: review.groups.map((g) =>
        g.id === groupId ? { ...g, questions: newQuestions } : g,
      ),
    });
  };

  // Group label editing state
  const [editingLabelGroupId, setEditingLabelGroupId] = useState<string | null>(null);
  const [editingLabelValue, setEditingLabelValue] = useState("");

  const handleRenameGroup = (groupId: string) => {
    const trimmed = editingLabelValue.trim();
    if (trimmed && review) {
      setReview({
        ...review,
        groups: review.groups.map((g) => g.id === groupId ? { ...g, label: trimmed } : g),
      });
    }
    setEditingLabelGroupId(null);
  };

  const getGroupQuestions = (groupId: string): string[] => {
    const group = resolvedGroups.find((g) => g.id === groupId);
    return group?.questions ?? [...FALLBACK_QUESTIONS];
  };


  const toggleSelected = (id: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  };



  const handleConcluir = useCallback(async () => {
    setIsSaving(true);
    try {
      const groupLabel = resolvedGroups[0]?.label;
      const allIds = users.map((u) => u.id);
      const selected = allIds.filter((id) => selectedIds.has(id));
      const unselected = allIds.filter((id) => !selectedIds.has(id));

      const promises: Promise<unknown>[] = [];

      if (selected.length > 0 && groupLabel) {
        // bulk-grupo grava o campo legado `grupo` (NOME), não grupo_id. As personas
        // já têm grupo_id correto (definido na geração); aqui só mantemos o nome
        // legado alinhado. Passar o id (UUID) corromperia o campo `grupo`.
        promises.push(personasApi.updateGrupoBulk(accessToken, { ids: selected, grupo: groupLabel }, customerHeaders));
      }
      if (unselected.length > 0) {
        promises.push(personasApi.deletePersonaBulk(accessToken, { ids: unselected }, customerHeaders));
      }

      if (promises.length > 0) {
        await Promise.all(promises);
      }

      if (review) {
        const nextGroups = resolvedGroups.map((g) => {
          const existing = groups.find((rg) => rg.id === g.id);
          const personaIds = (groupUserMap[g.id] ?? []).filter((id) => selectedIds.has(id));
          return {
            ...(existing ?? { id: g.id, label: g.label, description: g.description }),
            personaIds,
          };
        });
        setReview({ ...review, groups: nextGroups });
      }

      toast.success("Personas salvas!", {
        description: "Selecione um ou mais grupos para iniciar uma entrevista.",
      });
      navigate("/personas", {
        state: { selectedGroupIds: resolvedGroups.map((g) => g.id).filter(Boolean) },
      });
    } catch {
      toast.error("Erro ao salvar seleção de personas");
    } finally {
      setIsSaving(false);
    }
  }, [accessToken, customerHeaders, groups, groupUserMap, navigate, resolvedGroups, review, selectedIds, setReview, users]);



  return (
    <>
      <PageSidebarLayout sidebar={null} mobileSidebar="hidden">
        <ScrollArea className="flex-1 h-0 min-h-0">
          <div className={`px-4 sm:px-8 pt-8 ${MOBILE_CTA_CLEARANCE}`}>
              {/* ── Page header ── */}
              <PageHeader
                title="Personas Sintéticas"
                subtitle={isLoadingPersonas ? undefined : <><span className="font-medium text-foreground">{selectedIds.size}</span> perfis selecionados</>}
                actions={
                  <Button size="sm" className="hidden md:inline-flex shadow-sm" onClick={handleConcluir} disabled={isSaving}>
                    {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Concluir
                  </Button>
                }
              />

              {/* ── Groups + Grid ── */}
              {isLoadingPersonas ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                  {PERSONAS_SKELETON_KEYS.map((key) => (
                    <div key={key} className="rounded-md border p-2.5 flex flex-col gap-1.5">
                      <Skeleton className="size-8 rounded-full" />
                      <Skeleton className="h-3 w-3/4 rounded" />
                      <Skeleton className="h-2.5 w-1/2 rounded" />
                      <Skeleton className="h-2 w-2/3 rounded" />
                    </div>
                  ))}
                </div>
              ) : (
                resolvedGroups.map((group) => {
                const groupIds = groupUserMap[group.id] ?? [];
                const groupUsers = users.filter((u) => groupIds.includes(u.id));
                const isDragOver = dragOverGroupId === group.id;

                return (
                  <div
                    key={group.id}
                    id={`group-section-${group.id}`}
                    className={cn(
                      "rounded-lg transition-colors duration-200",
                      hasMultipleGroups && "mb-8 p-4 -mx-4 border-2 border-transparent",
                      isDragOver && hasMultipleGroups && "border-primary/40 bg-primary/5"
                    )}
                    {...getGroupDragProps(group.id)}
                  >
                    <GroupHeader
                      label={group.label}
                      initialDescription={group.description}
                      personaCount={groupUsers.length}
                      editingLabel={editingLabelGroupId === group.id}
                      editLabelValue={editingLabelValue}
                      onEditLabelChange={setEditingLabelValue}
                      onEditLabelStart={() => { setEditingLabelGroupId(group.id); setEditingLabelValue(group.label); }}
                      onEditLabelSave={() => handleRenameGroup(group.id)}
                      onEditLabelCancel={() => setEditingLabelGroupId(null)}
                    />
                    {groupUsers.length > 0 ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-3">
                        {groupUsers.map((user) => (
                          <PersonaItemCard
                            key={user.id}
                            user={user}
                            selected={selectedIds.has(user.id)}
                            onCheckedChange={(checked) => toggleSelected(user.id, !!checked)}
                            onClick={() => setViewingUser(user)}
                            draggable={enableDrag}
                            onDragStart={enableDrag ? (e) => handleDragStart(e, user.id, group.id) : undefined}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="flex items-center justify-center rounded-lg border-2 border-dashed border-border py-8 px-4 text-center">
                        <p className="text-sm text-muted-foreground">{emptyGroupMessage}</p>
                      </div>
                    )}
                  </div>
                );
                })
              )}
            </div>
          </ScrollArea>

        {/* CTA bar mobile — flutuante na base */}
        <div className="md:hidden absolute bottom-0 left-0 right-0 z-40 p-4 bg-gradient-to-t from-background via-background/95 to-transparent">
          <Button size="default" className="w-full shadow-md" onClick={handleConcluir} disabled={isSaving}>
            {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
            Concluir
          </Button>
        </div>
      </PageSidebarLayout>

      {/* ── Profile Modal ── */}
      <PersonaExplorerModal
        open={!!viewingUser}
        onOpenChange={(open) => { if (!open) setViewingUser(null); }}
        cluster={
          apiGrupos.find((g) => g.id === activeGroupId) ?? null
        }
        users={users}
        initialUserId={viewingUser?.id}
      />

      {/* ── Edit Modal ── */}
      <PersonaEditModal
        editingUser={pe.editingUser}
        editForm={pe.editForm}
        onClose={pe.closeEdit}
        onSave={pe.handleSaveEdit}
        updateEditField={pe.updateEditField}
      />

      {/* ── Section Edit Modal ── */}
      <PersonaSectionEditModal
        editingSection={pe.editingSection}
        sectionEditForm={pe.sectionEditForm}
        onClose={pe.closeSectionEdit}
        onSave={pe.handleSaveSectionEdit}
        updateSectionField={pe.updateSectionField}
      />

      {/* ── Delete Dialogs ── */}
      <PersonaDeleteDialogs
        deletingUser={pe.deletingUser}
        onDismissUser={() => pe.setDeletingUser(null)}
        onConfirmDeleteUser={() => {
          if (!pe.deletingUser) return;
          personasApi.deletePersona(accessToken, String(pe.deletingUser.id), customerHeaders)

            .then(() => { pe.handleConfirmDelete(); refetchPersonas(); })
            .catch(() => toast.error("Erro ao excluir persona"));
        }}
        deletingSection={pe.deletingSection}
        onDismissSection={() => pe.setDeletingSection(null)}
        onConfirmDeleteSection={pe.handleConfirmDeleteSection}
      />

      {/* ── Group Questions Modal ── */}
      {questionsGroup && (
        <GroupQuestionsModal
          open={!!questionsGroupId}
          onOpenChange={(open) => { if (!open) setQuestionsGroupId(null); }}
          groupLabel={questionsGroup.label}
          attributes={questionsGroup.attributes ?? []}
          questions={getGroupQuestions(questionsGroup.id)}
          onQuestionsChange={(q) => handleQuestionsChange(questionsGroup.id, q)}
        />
      )}

    </>
  );
}
