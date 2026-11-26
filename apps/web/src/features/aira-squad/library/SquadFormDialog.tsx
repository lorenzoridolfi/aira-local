import { useEffect, useState } from "react";
import { Crown } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Button } from "@aira/ui/components/button";
import { Checkbox } from "@aira/ui/components/checkbox";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { cn } from "@/lib/utils";
import { KnowledgeLinkField } from "@/features/knowledge/KnowledgeLinkField";
import { squadExpertIds } from "../lib/squad";
import type { Expert, ExpertSquad, SquadMember } from "../types";

export interface SquadFormValues {
  name: string;
  mission: string;
  leadId: string;
  leadTitle: string;
  members: SquadMember[];
  /** Docs da base de conhecimento vinculados ao squad (ids — mock). */
  knowledgeIds: string[];
}

interface SquadFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Time em edição; null = criação. */
  squad: ExpertSquad | null;
  experts: Expert[];
  onSave: (values: SquadFormValues) => void;
  onDelete?: () => void;
}

/** Criar/editar time: nome, missão, membros e lead (clique na coroa). */
export function SquadFormDialog({
  open,
  onOpenChange,
  squad,
  experts,
  onSave,
  onDelete,
}: SquadFormDialogProps) {
  const [name, setName] = useState("");
  const [mission, setMission] = useState("");
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [leadTitle, setLeadTitle] = useState("");
  const [knowledgeIds, setKnowledgeIds] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setName(squad?.name ?? "");
    setMission(squad?.mission ?? "");
    setMemberIds(squad ? squadExpertIds(squad) : []);
    setLeadId(squad?.leadId ?? null);
    setLeadTitle(squad?.leadTitle ?? "");
    setKnowledgeIds(squad?.knowledgeIds ?? []);
  }, [open, squad]);

  const toggleMember = (expertId: string) => {
    setMemberIds((prev) => {
      const next = prev.includes(expertId)
        ? prev.filter((id) => id !== expertId)
        : [...prev, expertId];
      // Lead removido do time perde a coroa; sem lead, o primeiro membro assume.
      if (!next.includes(leadId ?? "")) setLeadId(next[0] ?? null);
      return next;
    });
  };

  const canSave =
    name.trim().length > 0 &&
    memberIds.length > 0 &&
    !!leadId &&
    leadTitle.trim().length > 0;

  const handleSave = () => {
    if (!canSave || !leadId) return;
    // Membro que já estava no time preserva o subconjunto de habilidades;
    // membro novo entra com todas as habilidades do seu catálogo.
    const members = memberIds.map((expertId) => {
      const existing = squad?.members.find((m) => m.expertId === expertId);
      if (existing) return existing;
      const expert = experts.find((e) => e.id === expertId);
      return { expertId, skillIds: expert?.skills.map((s) => s.id) ?? [] };
    });
    onSave({
      name: name.trim(),
      mission: mission.trim(),
      leadId,
      leadTitle: leadTitle.trim(),
      members,
      knowledgeIds,
    });
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{squad ? "Editar squad" : "Criar squad"}</DialogTitle>
          <DialogDescription>
            Selecione os membros e marque a coroa para definir o lead: quem
            escopa, delega e faz a síntese final. O cargo dá o grau de
            hierarquia do lead no squad.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="squad-name">Nome do squad</Label>
            <Input
              id="squad-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Squad de descoberta"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="squad-mission">Missão</Label>
            <Input
              id="squad-mission"
              value={mission}
              onChange={(e) => setMission(e.target.value)}
              placeholder="Ex: Produz pesquisa e evidências sobre usuários"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="squad-lead-title">Cargo do lead</Label>
            <Input
              id="squad-lead-title"
              value={leadTitle}
              onChange={(e) => setLeadTitle(e.target.value)}
              placeholder="Ex: Diretor Criativo, Product Manager"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Membros</Label>
            <ScrollArea className="h-56 rounded-md border border-border">
              <div className="flex flex-col gap-0.5 p-2">
                {experts.map((expert) => {
                  const checked = memberIds.includes(expert.id);
                  const isLead = leadId === expert.id;
                  return (
                    <div
                      key={expert.id}
                      className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent/10"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={() => toggleMember(expert.id)}
                        aria-label={`Incluir ${expert.name}`}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                        {expert.name}
                      </span>
                      {checked && (
                        <button
                          type="button"
                          onClick={() => setLeadId(expert.id)}
                          aria-label={`Definir ${expert.name} como lead`}
                          aria-pressed={isLead}
                          className={cn(
                            "rounded-md p-1 transition-colors",
                            isLead
                              ? "text-warning"
                              : "text-muted-foreground/40 hover:text-muted-foreground",
                          )}
                        >
                          <Crown className="size-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </ScrollArea>
          </div>
          <KnowledgeLinkField value={knowledgeIds} onChange={setKnowledgeIds} />
        </div>

        <DialogFooter className="gap-2">
          {squad && onDelete && (
            <Button
              variant="ghost"
              className="mr-auto text-destructive hover:text-destructive"
              onClick={onDelete}
            >
              Excluir squad
            </Button>
          )}
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={handleSave} disabled={!canSave}>
            {squad ? "Salvar alterações" : "Criar squad"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
