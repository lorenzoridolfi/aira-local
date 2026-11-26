import { useEffect, useState } from "react";
import { Check, ChevronDown, CodeXml, Download, Eye, Pencil, X } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Chip } from "@aira/ui/components/chip";
import { ToggleGroup, ToggleGroupItem } from "@aira/ui/components/toggle-group";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@aira/ui/components/collapsible";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { TagInput } from "@aira/ui/components/tag-input";
import { Textarea } from "@aira/ui/components/textarea";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import {
  KNOWLEDGE_CATEGORIES,
  type KnowledgeDoc,
} from "./knowledge-nav";

/**
 * KnowledgeDocPanel — detalhe do documento renderizado NA ÁREA à direita da
 * árvore (master-detail, como Squads/Perfis; era um Dialog antes).
 *
 * Conteúdo por tipo: md/txt têm o toggle Preview ⇄ Código (código = editor
 * mono com Salvar/Descartar quando sujo — doc novo em branco já abre nele);
 * pdf usa o objectURL de upload num iframe (docs do seed não têm arquivo real
 * — aviso); docx/xlsx só metadados. O accordion Editar cobre só os metadados;
 * "Usado por" lista os squads/experts vinculados ao doc.
 */
export function KnowledgeDocPanel({
  doc,
  usedBy,
  folders,
  onSave,
  onClose,
  onDownload,
}: {
  doc: KnowledgeDoc;
  /** Nomes de squads/experts com este doc vinculado (chips "Usado por"). */
  usedBy?: string[];
  /** Pastas vivas do explorer pro Select de tema (fallback: catálogo do seed). */
  folders?: Array<{ id: string; label: string }>;
  onSave: (next: KnowledgeDoc) => void;
  onClose: () => void;
  /** Baixar o arquivo (o dono decide o fallback quando não há o que baixar). */
  onDownload?: () => void;
}) {
  const folderOptions = folders ?? KNOWLEDGE_CATEGORIES;
  const [name, setName] = useState("");
  // Edição inline do nome (padrão do título do canvas): clique abre o input;
  // Enter/check confirma E JÁ PERSISTE (o Salvar vive dentro do accordion e
  // cobre só os metadados); Escape/X reverte pro valor de antes da edição.
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameBeforeEdit, setNameBeforeEdit] = useState("");
  const [category, setCategory] = useState("regulation");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [content, setContent] = useState("");
  // Toggle da área de conteúdo (só md/txt). Doc em branco cai direto no código.
  const [view, setView] = useState<"preview" | "code">("preview");
  // Accordion Editar (metadados) — fechado por padrão; Salvar colapsa de volta.
  const [editOpen, setEditOpen] = useState(false);

  const hasTextContent = doc.content !== undefined;
  const savedContent = doc.content ?? "";
  const contentDirty = hasTextContent && content !== savedContent;

  // Re-popula só na TROCA de doc (por id): updates do mesmo doc (ex.: rename
  // inline persistido pelo pai) não podem clobberar edições em curso no form.
  useEffect(() => {
    setName(doc.name);
    setIsEditingName(false);
    setCategory(doc.category);
    setDescription(doc.description);
    setTags(doc.tags);
    setContent(doc.content ?? "");
    setView(doc.content === "" ? "code" : "preview");
    setEditOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ver comentário acima
  }, [doc.id]);

  const startNameEdit = () => {
    setNameBeforeEdit(name);
    setIsEditingName(true);
  };

  const commitName = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setName(nameBeforeEdit);
      setIsEditingName(false);
      return;
    }
    setName(trimmed);
    setIsEditingName(false);
    if (trimmed !== doc.name) onSave({ ...doc, name: trimmed });
  };

  const cancelNameEdit = () => {
    setName(nameBeforeEdit);
    setIsEditingName(false);
  };

  const handleSave = () => {
    if (!name.trim()) return;
    onSave({
      ...doc,
      name: name.trim(),
      category,
      description: description.trim(),
      tags,
    });
    setEditOpen(false);
  };

  // Descarta as edições locais do form, voltando aos valores salvos do doc.
  const handleRevert = () => {
    setCategory(doc.category);
    setDescription(doc.description);
    setTags(doc.tags);
  };

  // Persiste o conteúdo editado no modo Código (tamanho/data acompanham).
  const saveContent = () => {
    onSave({
      ...doc,
      content,
      size: new Blob([content]).size,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
  };

  // Conteúdo por tipo — texto editável, PDF (com ou sem arquivo) ou sem preview.
  const renderConteudoPorTipo = () => {
    if (hasTextContent) {
      return (
        <div className="flex max-w-2xl flex-col gap-2">
          {view === "preview" ? (
            <div className="rounded-md border border-border p-4">
              {content.trim() ? (
                <ChatMarkdown content={content} />
              ) : (
                <p className="text-center text-xs text-muted-foreground">
                  Documento vazio — alterne pra Código pra escrever.
                </p>
              )}
            </div>
          ) : (
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              aria-label="Código do documento"
              rows={16}
              className="font-mono text-xs"
            />
          )}
        </div>
      );
    }
    if (doc.type === "pdf" && doc.url) {
      return (
        <iframe
          title={doc.name}
          src={doc.url}
          className="h-72 w-full max-w-2xl rounded-md border border-border"
        />
      );
    }
    if (doc.type === "pdf") {
      return (
        <p className="max-w-2xl rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
          Preview indisponível no mock — o arquivo original não está no
          navegador.
        </p>
      );
    }
    return (
      <p className="max-w-2xl rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
        Sem preview pra este formato — os metadados acima seguem editáveis.
      </p>
    );
  };

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-4 p-6">
        {/* Linha do título: nome editável inline (padrão do canvas) à esquerda
            e Baixar + trigger do accordion Editar + Fechar na outra ponta.
            Os campos de metadados ficam colapsados até o Editar abrir. */}
        <Collapsible open={editOpen} onOpenChange={setEditOpen} className="flex flex-col gap-4">
          <div className="flex max-w-2xl items-center justify-between gap-2">
            {isEditingName ? (
              <div className="flex max-w-sm flex-1 items-center gap-1">
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitName();
                    if (e.key === "Escape") cancelNameEdit();
                  }}
                  aria-label="Nome"
                  className="h-7 min-w-0 flex-1 text-sm"
                  autoFocus
                />
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={commitName}
                  aria-label="Confirmar nome"
                  className="size-7 shrink-0 p-0"
                >
                  <Check className="size-3.5" />
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={cancelNameEdit}
                  aria-label="Cancelar edição do nome"
                  className="size-7 shrink-0 p-0"
                >
                  <X className="size-3.5" />
                </Button>
              </div>
            ) : (
              <button
                type="button"
                onClick={startNameEdit}
                title={name}
                className="group flex min-w-0 max-w-sm items-center gap-1.5 rounded px-1 py-0.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-accent/10"
              >
                <span className="truncate">{name}</span>
                <Pencil className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            )}
            <div className="flex shrink-0 items-center gap-1">
              {onDownload && (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={onDownload}
                  aria-label="Baixar"
                  className="size-7 p-0 text-muted-foreground"
                >
                  <Download className="size-3.5" />
                </Button>
              )}
              <CollapsibleTrigger asChild>
                <Button
                  size="xs"
                  variant="ghost"
                  className="gap-1 text-muted-foreground [&[data-state=open]>svg]:rotate-180"
                >
                  Editar
                  <ChevronDown className="size-3.5 transition-transform duration-200" />
                </Button>
              </CollapsibleTrigger>
              <Button
                size="xs"
                variant="ghost"
                onClick={onClose}
                aria-label="Fechar"
                className="size-7 p-0 text-muted-foreground"
              >
                <X className="size-3.5" />
              </Button>
            </div>
          </div>

          <CollapsibleContent>
            <div className="grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="kdoc-category">Tema</Label>
                <Select
                  value={category}
                  onValueChange={(v) => setCategory(v)}
                >
                  <SelectTrigger id="kdoc-category" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {folderOptions.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="kdoc-description">Descrição</Label>
                <Input
                  id="kdoc-description"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="kdoc-tags">Tags</Label>
                <TagInput
                  id="kdoc-tags"
                  value={tags}
                  onChange={setTags}
                  placeholder="Digite e pressione Enter"
                />
              </div>
            </div>
            {/* Ações escopadas ao que o accordion edita: Reverter descarta as
                alterações locais; Salvar persiste e colapsa (o painel fica). */}
            <div className="mt-3 flex max-w-2xl justify-end gap-2">
              <Button variant="outline" onClick={handleRevert}>
                Reverter
              </Button>
              <Button onClick={handleSave} disabled={!name.trim()}>
                Salvar
              </Button>
            </div>
          </CollapsibleContent>
        </Collapsible>

        {/* Linha "Usado por" (vínculos reversos) + toggle Preview ⇄ Código na
            outra extremidade (ícones, ToggleGroup do DS). As ações de salvar
            aparecem ao lado do toggle quando o código sujou. */}
        {((usedBy && usedBy.length > 0) || hasTextContent) && (
          <div className="flex max-w-2xl items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              {usedBy && usedBy.length > 0 && (
                <>
                  <span className="text-xs text-muted-foreground">Usado por</span>
                  {usedBy.map((label) => (
                    <Chip key={label} variant="outline" size="sm">
                      <span className="max-w-40 truncate">{label}</span>
                    </Chip>
                  ))}
                </>
              )}
            </div>
            {hasTextContent && (
              <div className="flex shrink-0 items-center gap-1.5">
                {contentDirty && (
                  <>
                    <Button size="xs" variant="ghost" onClick={() => setContent(savedContent)}>
                      Descartar
                    </Button>
                    <Button size="xs" onClick={saveContent}>
                      Salvar conteúdo
                    </Button>
                  </>
                )}
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="xs"
                  aria-label="Modo de visualização"
                  value={view}
                  // Radix manda "" ao clicar no ativo — modo sempre tem um valor.
                  onValueChange={(v) => v && setView(v as "preview" | "code")}
                >
                  <ToggleGroupItem value="preview" aria-label="Preview">
                    <Eye />
                  </ToggleGroupItem>
                  <ToggleGroupItem value="code" aria-label="Código">
                    <CodeXml />
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
            )}
          </div>
        )}

        {/* Conteúdo por tipo */}
        {renderConteudoPorTipo()}

      </div>
    </ScrollArea>
  );
}
