import { Button } from "@aira/ui/components/button";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Textarea } from "@aira/ui/components/textarea";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogFooter,
} from "@/components/shared/responsive-modal";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { RadioGroup, RadioGroupItem } from "@aira/ui/components/radio-group";
import type { PersonaProfile } from "@/features/users/types";

interface PersonaEditModalProps {
  editingUser: PersonaProfile | null;
  editForm: PersonaProfile | null;
  onClose: () => void;
  onSave: () => void;
  updateEditField: <K extends keyof PersonaProfile>(field: K, value: PersonaProfile[K]) => void;
}

export function PersonaEditModal({
  editingUser,
  editForm,
  onClose,
  onSave,
  updateEditField,
}: PersonaEditModalProps) {
  return (
    <ResponsiveDialog open={!!editingUser} onOpenChange={(open) => { if (!open) onClose(); }}>
      <ResponsiveDialogContent
        className="max-w-[540px] max-h-[85vh] flex flex-col overflow-hidden"
        mobileClassName="max-h-[88vh] flex flex-col px-6"
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Editar persona</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        {editForm && (
          <ScrollArea className="flex-1 -mx-6 px-6">
            <div className="flex flex-col gap-6 py-2">
              <p className="text-xs font-medium text-muted-foreground/60 pt-2">
                Dados demográficos
              </p>

              <div className="flex flex-col gap-1.5">
                <Label>Nome completo</Label>
                <Input value={editForm.nome} onChange={(e) => updateEditField("nome", e.target.value)} placeholder="Ex: Maria Oliveira" />
              </div>

              <div className="flex flex-col gap-2">
                <Label>Gênero</Label>
                <RadioGroup value={editForm.sexo.toLowerCase()} onValueChange={(v) => updateEditField("sexo", v.charAt(0).toUpperCase() + v.slice(1))} className="flex gap-4">
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="masculino" id="edit-g-masc" />
                    <Label htmlFor="edit-g-masc" className="text-xs font-normal cursor-pointer">Masculino</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="feminino" id="edit-g-fem" />
                    <Label htmlFor="edit-g-fem" className="text-xs font-normal cursor-pointer">Feminino</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value="outro" id="edit-g-outro" />
                    <Label htmlFor="edit-g-outro" className="text-xs font-normal cursor-pointer">Outro</Label>
                  </div>
                </RadioGroup>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Cidade</Label>
                <Input value={editForm.cidade} onChange={(e) => updateEditField("cidade", e.target.value)} placeholder="Cidade, UF" />
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Profissão e cargo</Label>
                <Input value={editForm.profissao} onChange={(e) => updateEditField("profissao", e.target.value)} placeholder="Ex: Engenheira de Software, Tech Lead" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full">
                <div className="flex flex-col gap-1.5">
                  <Label>Nível de escolaridade</Label>
                  <Select value={editForm.escolaridade} onValueChange={(v) => updateEditField("escolaridade", v)}>
                    <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Fundamental">Fundamental</SelectItem>
                      <SelectItem value="Médio">Médio</SelectItem>
                      <SelectItem value="Técnico">Técnico</SelectItem>
                      <SelectItem value="Superior incompleto">Superior incompleto</SelectItem>
                      <SelectItem value="Superior completo">Superior completo</SelectItem>
                      <SelectItem value="Pós-graduação">Pós-graduação</SelectItem>
                      <SelectItem value="MBA">MBA</SelectItem>
                      <SelectItem value="Mestrado">Mestrado</SelectItem>
                      <SelectItem value="Doutorado">Doutorado</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Classe social</Label>
                  <Select value={editForm.classe} onValueChange={(v) => updateEditField("classe", v)}>
                    <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="A">Classe A</SelectItem>
                      <SelectItem value="B1">Classe B1</SelectItem>
                      <SelectItem value="B2">Classe B2</SelectItem>
                      <SelectItem value="C1">Classe C1</SelectItem>
                      <SelectItem value="C2">Classe C2</SelectItem>
                      <SelectItem value="D">Classe D</SelectItem>
                      <SelectItem value="E">Classe E</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <Label>Estado civil</Label>
                <Select value={editForm.estadoCivil} onValueChange={(v) => updateEditField("estadoCivil", v)}>
                  <SelectTrigger className="max-w-xs"><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Solteira">Solteiro(a)</SelectItem>
                    <SelectItem value="Casada">Casado(a)</SelectItem>
                    <SelectItem value="União estável">União estável</SelectItem>
                    <SelectItem value="Divorciado">Divorciado(a)</SelectItem>
                    <SelectItem value="Viúvo">Viúvo(a)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label>Idade</Label>
                  <Input type="number" value={editForm.idade} onChange={(e) => updateEditField("idade", Number(e.target.value))} placeholder="Ex: 32" />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Filhos</Label>
                  <Input type="number" value={editForm.filhos} onChange={(e) => updateEditField("filhos", Number(e.target.value))} placeholder="0" />
                </div>
              </div>

              <div className="h-px bg-border/50 my-1" />

              <div className="flex flex-col gap-1.5">
                <Label>Resumo</Label>
                <Textarea rows={3} value={editForm.resumo} onChange={(e) => updateEditField("resumo", e.target.value)} placeholder="Descreva brevemente esta persona..." />
              </div>
            </div>
          </ScrollArea>
        )}
        <ResponsiveDialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={onSave}>Salvar</Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
