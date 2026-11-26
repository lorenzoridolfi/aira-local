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
import { sectionLabels } from "@/hooks/use-persona-editing";
import type { PersonaProfile } from "@/features/users/types";

const tagsToString = (tags: string[]) => tags.join(", ");
const stringToTags = (str: string) => str.split(",").map((s: string) => s.trim()).filter(Boolean);

interface PersonaSectionEditModalProps {
  editingSection: string | null;
  sectionEditForm: PersonaProfile | null;
  onClose: () => void;
  onSave: () => void;
  updateSectionField: (path: string, value: unknown) => void;
}

export function PersonaSectionEditModal({
  editingSection,
  sectionEditForm,
  onClose,
  onSave,
  updateSectionField,
}: PersonaSectionEditModalProps) {
  return (
    <ResponsiveDialog open={!!editingSection} onOpenChange={(open) => { if (!open) onClose(); }}>
      <ResponsiveDialogContent
        className="max-w-[540px] max-h-[85vh] flex flex-col overflow-hidden"
        mobileClassName="max-h-[88vh] flex flex-col px-6"
      >
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Editar {editingSection ? sectionLabels[editingSection] : ""}</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        {sectionEditForm && (
          <ScrollArea className="flex-1 -mx-6 px-6">
            <div className="flex flex-col gap-4 py-2">

              {/* ── Demografia ── */}
              {editingSection === "demografia" && (<>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <Label>Idade</Label>
                    <Input type="number" value={sectionEditForm.idade} onChange={(e) => updateSectionField("idade", Number(e.target.value))} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Gênero</Label>
                    <Input value={sectionEditForm.sexo} onChange={(e) => updateSectionField("sexo", e.target.value)} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <Label>Cidade</Label>
                    <Input value={sectionEditForm.cidade} onChange={(e) => updateSectionField("cidade", e.target.value)} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Bairro</Label>
                    <Input value={sectionEditForm.bairro} onChange={(e) => updateSectionField("bairro", e.target.value)} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <Label>Profissão</Label>
                    <Input value={sectionEditForm.profissao} onChange={(e) => updateSectionField("profissao", e.target.value)} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Cargo</Label>
                    <Input value={sectionEditForm.cargo} onChange={(e) => updateSectionField("cargo", e.target.value)} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <Label>Escolaridade</Label>
                    <Select value={sectionEditForm.escolaridade} onValueChange={(v) => updateSectionField("escolaridade", v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {["Fundamental", "Médio", "Técnico", "Superior incompleto", "Superior completo", "Pós-graduação", "MBA", "Mestrado", "Doutorado"].map((v) => (
                          <SelectItem key={v} value={v}>{v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Classe Social</Label>
                    <Select value={sectionEditForm.classe} onValueChange={(v) => updateSectionField("classe", v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {["A", "B1", "B2", "C1", "C2", "D", "E"].map((v) => (
                          <SelectItem key={v} value={v}>Classe {v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <Label>Estado Civil</Label>
                    <Select value={sectionEditForm.estadoCivil} onValueChange={(v) => updateSectionField("estadoCivil", v)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {["Solteira", "Casada", "União estável", "Divorciado", "Viúvo"].map((v) => (
                          <SelectItem key={v} value={v}>{v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Filhos</Label>
                    <Input type="number" value={sectionEditForm.filhos} onChange={(e) => updateSectionField("filhos", Number(e.target.value))} />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Renda Familiar</Label>
                  <Input value={sectionEditForm.rendaFamiliar} onChange={(e) => updateSectionField("rendaFamiliar", e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Idade dos Filhos</Label>
                  <Input value={sectionEditForm.idadeFilhos} onChange={(e) => updateSectionField("idadeFilhos", e.target.value)} />
                </div>
              </>)}

              {/* ── Narrativa ── */}
              {editingSection === "narrativa" && (<>
                <div className="flex flex-col gap-1.5">
                  <Label>Status Atual</Label>
                  <Textarea rows={3} value={sectionEditForm.narrativa?.statusAtual ?? ""} onChange={(e) => updateSectionField("narrativa.statusAtual", e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Geração</Label>
                  <Input value={sectionEditForm.narrativa?.geracao ?? ""} onChange={(e) => updateSectionField("narrativa.geracao", e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Referências Culturais (separadas por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.narrativa?.referenciasCulturais ?? [])} onChange={(e) => updateSectionField("narrativa.referenciasCulturais", stringToTags(e.target.value))} />
                </div>
              </>)}

              {/* ── Personalidade ── */}
              {editingSection === "personalidade" && (<>
                <p className="text-xs font-medium text-muted-foreground/60">OCEAN Big Five (0 a 1)</p>
                <div className="grid grid-cols-2 gap-4">
                  {([
                    ["openness", "Abertura"],
                    ["conscientiousness", "Conscienciosidade"],
                    ["extraversion", "Extroversão"],
                    ["agreeableness", "Amabilidade"],
                    ["neuroticism", "Neuroticismo"],
                  ] as const).map(([key, label]) => (
                    <div key={key} className="flex flex-col gap-1.5">
                      <Label>{label}</Label>
                      <Input type="number" step={0.01} min={0} max={1} value={sectionEditForm.personalidade?.ocean?.[key] ?? 0} onChange={(e) => updateSectionField(`personalidade.ocean.${key}`, Number(e.target.value))} />
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <Label>Tom Base</Label>
                    <Input value={sectionEditForm.personalidade?.tomBase ?? ""} onChange={(e) => updateSectionField("personalidade.tomBase", e.target.value)} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Estilo de Decisão</Label>
                    <Input value={sectionEditForm.personalidade?.estiloDecisao ?? ""} onChange={(e) => updateSectionField("personalidade.estiloDecisao", e.target.value)} />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <Label>Tolerância a Risco</Label>
                    <Input value={sectionEditForm.personalidade?.toleranciaRisco ?? ""} onChange={(e) => updateSectionField("personalidade.toleranciaRisco", e.target.value)} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Racionalidade</Label>
                    <Input value={sectionEditForm.personalidade?.racionalidade ?? ""} onChange={(e) => updateSectionField("personalidade.racionalidade", e.target.value)} />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Comunicação (separadas por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.personalidade?.comunicacao ?? [])} onChange={(e) => updateSectionField("personalidade.comunicacao", stringToTags(e.target.value))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Valores de Schwartz (separados por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.personalidade?.valoresSchwartz ?? [])} onChange={(e) => updateSectionField("personalidade.valoresSchwartz", stringToTags(e.target.value))} />
                </div>
              </>)}

              {/* ── Axiomas ── */}
              {editingSection === "axiomas" && (<>
                <div className="flex flex-col gap-1.5">
                  <Label>Visão de Mundo</Label>
                  <Textarea rows={3} value={sectionEditForm.axiomas?.visaoMundo ?? ""} onChange={(e) => updateSectionField("axiomas.visaoMundo", e.target.value)} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Valores Centrais (separados por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.axiomas?.valoresCentrais ?? [])} onChange={(e) => updateSectionField("axiomas.valoresCentrais", stringToTags(e.target.value))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Anti-valores (separados por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.axiomas?.antiValores ?? [])} onChange={(e) => updateSectionField("axiomas.antiValores", stringToTags(e.target.value))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Princípios Éticos (separados por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.axiomas?.principiosEticos ?? [])} onChange={(e) => updateSectionField("axiomas.principiosEticos", stringToTags(e.target.value))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Prioridades de Vida (separadas por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.axiomas?.prioridadesVida ?? [])} onChange={(e) => updateSectionField("axiomas.prioridadesVida", stringToTags(e.target.value))} />
                </div>
              </>)}

              {/* ── Conhecimento ── */}
              {editingSection === "conhecimento" && (<>
                <div className="flex flex-col gap-1.5">
                  <Label>Pontos de conhecimento (separados por vírgula)</Label>
                  <Textarea
                    rows={2}
                    value={tagsToString(sectionEditForm.conhecimento?.pontos ?? [])}
                    onChange={(e) => updateSectionField("conhecimento.pontos", stringToTags(e.target.value))}
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Tópicos Especialista (separados por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.conhecimento?.expertTopics ?? [])} onChange={(e) => updateSectionField("conhecimento.expertTopics", stringToTags(e.target.value))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Conhecimento Intermediário (separados por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.conhecimento?.intermediateTopics ?? [])} onChange={(e) => updateSectionField("conhecimento.intermediateTopics", stringToTags(e.target.value))} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Desconhece (separados por vírgula)</Label>
                  <Textarea rows={2} value={tagsToString(sectionEditForm.conhecimento?.ignorantTopics ?? [])} onChange={(e) => updateSectionField("conhecimento.ignorantTopics", stringToTags(e.target.value))} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <Label>Velocidade de Aprendizado</Label>
                    <Input value={sectionEditForm.conhecimento?.velocidadeAprendizado ?? ""} onChange={(e) => updateSectionField("conhecimento.velocidadeAprendizado", e.target.value)} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Consciência de Marca</Label>
                    <Input value={sectionEditForm.conhecimento?.conscienciaMarca ?? ""} onChange={(e) => updateSectionField("conhecimento.conscienciaMarca", e.target.value)} />
                  </div>
                </div>
              </>)}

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
