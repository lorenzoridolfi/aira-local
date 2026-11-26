import { useState, useCallback } from "react";
import { toast } from "sonner";
import type { PersonaProfile } from "@/features/users/types";

const sectionLabels: Record<string, string> = {
  demografia: "Demografia",
  narrativa: "Narrativa / Timeline",
  personalidade: "Personalidade (OCEAN Big Five)",
  axiomas: "Axiomas e Valores",
  conhecimento: "Conhecimento de Domínio",
};

interface UsePersonaEditingOptions {
  users: PersonaProfile[];
  setUsers: React.Dispatch<React.SetStateAction<PersonaProfile[]>>;
  viewingUser: PersonaProfile | null;
}

export function usePersonaEditing({ users, setUsers, viewingUser }: UsePersonaEditingOptions) {
  const [editingUser, setEditingUser] = useState<PersonaProfile | null>(null);
  const [editForm, setEditForm] = useState<PersonaProfile | null>(null);
  const [deletingUser, setDeletingUser] = useState<PersonaProfile | null>(null);

  const [editingSection, setEditingSection] = useState<string | null>(null);
  const [sectionEditForm, setSectionEditForm] = useState<PersonaProfile | null>(null);
  const [deletingSection, setDeletingSection] = useState<string | null>(null);

  const handleOpenEdit = useCallback((user: PersonaProfile) => {
    setEditingUser(user);
    setEditForm({ ...user });
  }, []);

  const handleSaveEdit = useCallback(() => {
    if (!editForm) return;
    setUsers((prev) => prev.map((u) => (u.id === editForm.id ? editForm : u)));
    setEditingUser(null);
    setEditForm(null);
    toast.success("Persona atualizada", {
      description: `${editForm.nome} foi editada com sucesso.`,
    });
  }, [editForm, setUsers]);

  const handleConfirmDelete = useCallback(() => {
    if (!deletingUser) return;
    const nome = deletingUser.nome;
    setUsers((prev) => prev.filter((u) => u.id !== deletingUser.id));
    setDeletingUser(null);
    toast.success("Persona removida", {
      description: `${nome} foi excluída da lista.`,
    });
  }, [deletingUser, setUsers]);

  const updateEditField = useCallback(<K extends keyof PersonaProfile>(key: K, value: PersonaProfile[K]) => {
    setEditForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }, []);

  const handleOpenSectionEdit = useCallback((section: string) => {
    if (!viewingUser) return;
    setEditingSection(section);
    setSectionEditForm(JSON.parse(JSON.stringify(viewingUser)));
  }, [viewingUser]);

  const handleSaveSectionEdit = useCallback(() => {
    if (!sectionEditForm || !editingSection) return;
    setUsers((prev) => prev.map((u) => (u.id === sectionEditForm.id ? sectionEditForm : u)));
    toast.success(`${sectionLabels[editingSection]} atualizada`);
    setEditingSection(null);
    setSectionEditForm(null);
  }, [sectionEditForm, editingSection, setUsers]);

  const handleConfirmDeleteSection = useCallback(() => {
    if (!deletingSection || !viewingUser) return;
    const updated: PersonaProfile = JSON.parse(JSON.stringify(viewingUser));
    switch (deletingSection) {
      case "demografia":
        Object.assign(updated, { idade: 0, sexo: "", cidade: "", bairro: "", profissao: "", cargo: "", escolaridade: "", rendaFamiliar: "", classe: "", estadoCivil: "", filhos: 0, idadeFilhos: "" });
        break;
      case "narrativa":
        updated.narrativa = { statusAtual: "", timeline: [], relacionamentos: [], geracao: "", referenciasCulturais: [] };
        break;
      case "personalidade":
        updated.personalidade = { ocean: { openness: 0, conscientiousness: 0, extraversion: 0, agreeableness: 0, neuroticism: 0 }, tomBase: "", estiloDecisao: "", toleranciaRisco: "", racionalidade: "", comunicacao: [], valoresSchwartz: [] };
        break;
      case "axiomas":
        updated.axiomas = { visaoMundo: "", valoresCentrais: [], antiValores: [], principiosEticos: [], prioridadesVida: [] };
        break;
      case "conhecimento":
        updated.conhecimento = { pontos: [], expertTopics: [], intermediateTopics: [], ignorantTopics: [], velocidadeAprendizado: "", conscienciaMarca: "" };
        break;
    }
    setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    toast.success(`${sectionLabels[deletingSection]} removida`);
    setDeletingSection(null);
  }, [deletingSection, viewingUser, setUsers]);

  const updateSectionField = useCallback((path: string, value: unknown) => {
    setSectionEditForm((prev) => {
      if (!prev) return prev;
      const updated = JSON.parse(JSON.stringify(prev)) as PersonaProfile;
      const keys = path.split(".");
      let cursor: Record<string, unknown> = updated as unknown as Record<string, unknown>;
      for (let i = 0; i < keys.length - 1; i++) {
        const next = cursor[keys[i]];
        if (next == null || typeof next !== "object") {
          cursor[keys[i]] = {};
        }
        cursor = cursor[keys[i]] as Record<string, unknown>;
      }
      cursor[keys[keys.length - 1]] = value;
      return updated;
    });
  }, []);

  const closeEdit = useCallback(() => {
    setEditingUser(null);
    setEditForm(null);
  }, []);

  const closeSectionEdit = useCallback(() => {
    setEditingSection(null);
    setSectionEditForm(null);
  }, []);

  return {
    // State
    editingUser,
    editForm,
    deletingUser,
    setDeletingUser,
    editingSection,
    sectionEditForm,
    deletingSection,
    setDeletingSection,
    // Handlers
    handleOpenEdit,
    handleSaveEdit,
    handleConfirmDelete,
    updateEditField,
    handleOpenSectionEdit,
    handleSaveSectionEdit,
    handleConfirmDeleteSection,
    updateSectionField,
    closeEdit,
    closeSectionEdit,
  };
}

export { sectionLabels };
