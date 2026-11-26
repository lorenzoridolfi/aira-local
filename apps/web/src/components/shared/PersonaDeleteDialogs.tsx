import {
  ResponsiveAlertDialog,
  ResponsiveAlertDialogAction,
  ResponsiveAlertDialogCancel,
  ResponsiveAlertDialogContent,
  ResponsiveAlertDialogDescription,
  ResponsiveAlertDialogFooter,
  ResponsiveAlertDialogHeader,
  ResponsiveAlertDialogTitle,
} from "@/components/shared/responsive-modal";
import type { PersonaProfile } from "@/features/users/types";
import { sectionLabels } from "@/hooks/use-persona-editing";

interface PersonaDeleteDialogsProps {
  deletingUser: PersonaProfile | null;
  onDismissUser: () => void;
  onConfirmDeleteUser: () => void;
  deletingSection: string | null;
  onDismissSection: () => void;
  onConfirmDeleteSection: () => void;
}

export function PersonaDeleteDialogs({
  deletingUser,
  onDismissUser,
  onConfirmDeleteUser,
  deletingSection,
  onDismissSection,
  onConfirmDeleteSection,
}: PersonaDeleteDialogsProps) {
  return (
    <>
      {/* ── Delete Persona Confirmation ── */}
      <ResponsiveAlertDialog open={!!deletingUser} onOpenChange={(open) => { if (!open) onDismissUser(); }}>
        <ResponsiveAlertDialogContent mobileClassName="px-4">
          <ResponsiveAlertDialogHeader>
            <ResponsiveAlertDialogTitle>Excluir persona?</ResponsiveAlertDialogTitle>
            <ResponsiveAlertDialogDescription>
              <strong>{deletingUser?.nome}</strong> será removida permanentemente da lista.
            </ResponsiveAlertDialogDescription>
          </ResponsiveAlertDialogHeader>
          <ResponsiveAlertDialogFooter>
            <ResponsiveAlertDialogCancel>Cancelar</ResponsiveAlertDialogCancel>
            <ResponsiveAlertDialogAction
              onClick={onConfirmDeleteUser}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Sim, excluir
            </ResponsiveAlertDialogAction>
          </ResponsiveAlertDialogFooter>
        </ResponsiveAlertDialogContent>
      </ResponsiveAlertDialog>

      {/* ── Delete Section Confirmation ── */}
      <ResponsiveAlertDialog open={!!deletingSection} onOpenChange={(open) => { if (!open) onDismissSection(); }}>
        <ResponsiveAlertDialogContent mobileClassName="px-4">
          <ResponsiveAlertDialogHeader>
            <ResponsiveAlertDialogTitle>Limpar seção?</ResponsiveAlertDialogTitle>
            <ResponsiveAlertDialogDescription>
              Todos os dados de <strong>{deletingSection ? sectionLabels[deletingSection] : ""}</strong> serão removidos para esta persona.
            </ResponsiveAlertDialogDescription>
          </ResponsiveAlertDialogHeader>
          <ResponsiveAlertDialogFooter>
            <ResponsiveAlertDialogCancel>Cancelar</ResponsiveAlertDialogCancel>
            <ResponsiveAlertDialogAction
              onClick={onConfirmDeleteSection}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Sim, limpar
            </ResponsiveAlertDialogAction>
          </ResponsiveAlertDialogFooter>
        </ResponsiveAlertDialogContent>
      </ResponsiveAlertDialog>
    </>
  );
}
