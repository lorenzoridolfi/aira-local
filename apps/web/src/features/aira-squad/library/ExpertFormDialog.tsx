import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Button } from "@aira/ui/components/button";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Textarea } from "@aira/ui/components/textarea";
import { cn } from "@/lib/utils";
import { squadShortName } from "../components/ExpertsExplorerPanel";
import { squadExpertIds } from "../lib/squad";
import { KnowledgeLinkField } from "@/features/knowledge/KnowledgeLinkField";
import type { Expert, ExpertSquad } from "../types";

export interface ExpertFormValues {
  name: string;
  role: string;
  description: string;
  traits: string[];
  /** Times aos quais o expert pertence (ExpertSquad.id). */
  squadIds: string[];
  /** Docs da base de conhecimento vinculados ao expert (ids — mock). */
  knowledgeIds: string[];
}

interface ExpertFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Expert em edição; null = criação. */
  expert: Expert | null;
  /** Catálogo de squads — fonte das opções de associação. */
  squads: ExpertSquad[];
  onSave: (values: ExpertFormValues) => void;
  onDelete?: () => void;
  /** Substantivo do perfil nos títulos/botões (default "expert"). */
  kindNoun?: string;
}

/** Criar/editar perfil — camada superficial: campos descritivos do catálogo. */
export function ExpertFormDialog({
  open,
  onOpenChange,
  expert,
  squads,
  onSave,
  onDelete,
  kindNoun = "expert",
}: ExpertFormDialogProps) {
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [description, setDescription] = useState("");
  const [traits, setTraits] = useState("");
  const [squadIds, setSquadIds] = useState<string[]>([]);
  const [knowledgeIds, setKnowledgeIds] = useState<string[]>([]);

  // Re-popula o form a cada abertura (criação limpa; edição preenche).
  useEffect(() => {
    if (!open) return;
    setName(expert?.name ?? "");
    setRole(expert?.role ?? "");
    setDescription(expert?.description ?? "");
    setTraits(expert?.traits.join(", ") ?? "");
    setKnowledgeIds(expert?.knowledgeIds ?? []);
    // Edição: marca os squads de que o expert já participa.
    setSquadIds(
      expert
        ? squads.filter((t) => squadExpertIds(t).includes(expert.id)).map((t) => t.id)
        : [],
    );
  }, [open, expert, squads]);

  const toggleSquad = (id: string) =>
    setSquadIds((prev) =>
      prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id],
    );

  const canSave = name.trim().length > 0 && role.trim().length > 0;

  const handleSave = () => {
    if (!canSave) return;
    onSave({
      name: name.trim(),
      role: role.trim(),
      description: description.trim(),
      traits: traits.split(",").map((t) => t.trim()).filter(Boolean),
      squadIds,
      knowledgeIds,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{expert ? `Editar ${kindNoun}` : `Criar ${kindNoun}`}</DialogTitle>
          <DialogDescription>
            O nome é a expertise, sem nome próprio. As habilidades são
            gerenciadas depois, dentro do expert.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="expert-name">Nome da expertise</Label>
            <Input
              id="expert-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Analista de Dados"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="expert-role">Papel</Label>
            <Input
              id="expert-role"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="Ex: Investigação com usuários"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="expert-description">Descrição</Label>
            <Textarea
              id="expert-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="expert-traits">Traços</Label>
            <Input
              id="expert-traits"
              value={traits}
              onChange={(e) => setTraits(e.target.value)}
              placeholder="Ex: Metódico, Questionador, Detalhista"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Squads</Label>
            <div className="flex flex-wrap gap-1.5">
              {squads.map((squad) => {
                const active = squadIds.includes(squad.id);
                return (
                  <button
                    key={squad.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleSquad(squad.id)}
                    className={cn(
                      "rounded-full border px-2.5 py-1 text-xs transition-colors",
                      active
                        ? "border-primary/40 bg-primary/5 text-primary"
                        : "border-border text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {squadShortName(squad.name)}
                  </button>
                );
              })}
            </div>
          </div>
          <KnowledgeLinkField value={knowledgeIds} onChange={setKnowledgeIds} />
        </div>

        <DialogFooter className="gap-2">
          {expert && onDelete && (
            <Button
              variant="ghost"
              className="mr-auto text-destructive hover:text-destructive"
              onClick={onDelete}
            >
              Excluir {kindNoun}
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={!canSave}>
            {expert ? "Salvar alterações" : `Criar ${kindNoun}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
