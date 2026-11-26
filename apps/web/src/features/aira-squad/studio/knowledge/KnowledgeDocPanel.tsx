import { useEffect, useState } from "react";
import { Check, CodeXml, Download, Eye, Pencil, Plus, X, Zap } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { CodeBlock, CodeBlockCopyButton } from "@aira/ui/components/code-block";
import { IconButton } from "@aira/ui/components/icon-button";
import { ToggleGroup, ToggleGroupItem } from "@aira/ui/components/toggle-group";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Textarea } from "@aira/ui/components/textarea";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { TagInput } from "@aira/ui/components/tag-input";
import { UsedByMenu } from "@/components/shared/UsedByMenu";
import { SOB_A_TRILHA } from "@/features/aira-squad/components/Moldura";
import { DETAIL_FRAME } from "@/features/aira-squad/lib/catalog-card";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import {
  KNOWLEDGE_CATEGORIES,
  type KnowledgeDoc,
} from "@/features/knowledge/knowledge-nav";

/**
 * KnowledgeDocPanel — detalhe do documento renderizado NA ÁREA à direita da
 * árvore (master-detail, como Squads/Agentes; era um Dialog antes).
 *
 * Conteúdo por tipo: md/txt têm o toggle Preview ⇄ Código (código = editor
 * mono com Salvar/Descartar quando sujo — doc novo em branco já abre nele);
 * pdf usa o objectURL de upload num iframe (docs do seed não têm arquivo real
 * — aviso); docx/xlsx só metadados. Os metadados (Tema/Tags/Descrição) ficam
 * sempre visíveis — o accordion Editar saiu em 18/09, e Salvar/Reverter moram
 * na linha do título, onde vivia o trigger dele; os dois travam sem mudança.
 * `onClose` é opcional: some quando quem chama já tem uma Trilha que volta um
 * nível (o explorer da biblioteca), e aparece pra quem não tem esse degrau (o
 * repertório do agente, `AgentsExplorer`). "Usado por" lista os squads/experts
 * vinculados ao doc.
 */
/** Sentinela do item "Criar novo tema": nunca vira valor do campo. */
const CRIAR_TEMA = "__criar-tema__";

export function KnowledgeDocPanel({
  doc,
  onEditarNaBiblioteca,
  usedBy,
  folders,
  onSave,
  onDownload,
  onClose,
  onCreateFolder,
  pendingCategoryId,
  onPendingCategoryConsumed,
}: {
  doc: KnowledgeDoc;
  /** Nomes dos agentes que abrem este dossiê (o menu "Usado por"). */
  usedBy?: string[];
  /** Pastas vivas do explorer pro Select de tema (fallback: catálogo do seed). */
  folders?: Array<{ id: string; label: string }>;
  /** Grava o doc. OMITIDO, o painel inteiro vira leitura: sem renomear, sem
      Reverter/Salvar, sem editar o conteúdo, e os campos travados. É o que o
      repertório do agente precisa (decisão de 18/09) — antes ele passava uma
      recusa aqui, e a tela desenhava a edição toda para negá-la no clique. */
  onSave?: (next: KnowledgeDoc) => void;
  /** Leva ao doc na seção Dossiês. Presente só onde este painel é LEITURA. */
  onEditarNaBiblioteca?: () => void;
  /** Baixar o arquivo (o dono decide o fallback quando não há o que baixar). */
  onDownload?: () => void;
  /** Fechar o painel. Omitido, o botão some — é o caso de quem já tem uma
      Trilha que volta um nível (o explorer da biblioteca); quem abre o
      mesmo painel sem esse degrau (o repertório do agente) precisa dele. */
  onClose?: () => void;
  /** "Criar novo tema" no Select: abre o MESMO diálogo de Nova pasta da árvore. */
  onCreateFolder?: () => void;
  /** A pasta recém-criada por `onCreateFolder`, pra virar o Tema deste doc. */
  pendingCategoryId?: string | null;
  onPendingCategoryConsumed?: () => void;
}) {
  const folderOptions = folders ?? KNOWLEDGE_CATEGORIES;
  /** Há para onde gravar? É o que separa a seção Dossiês, que autora, do
      repertório do agente, que só lê. */
  const podeEditar = Boolean(onSave);
  const [name, setName] = useState("");
  // Edição inline do nome (padrão do título do canvas): clique abre o input;
  // Enter/check confirma E JÁ PERSISTE (Salvar, na mesma linha, cobre só o
  // resto dos metadados); Escape/X reverte pro valor de antes da edição.
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameBeforeEdit, setNameBeforeEdit] = useState("");
  const [category, setCategory] = useState("regulation");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [content, setContent] = useState("");
  // Toggle da área de conteúdo (só md/txt). Doc em branco cai direto no código.
  const [view, setView] = useState<"preview" | "code">("preview");

  const hasTextContent = doc.content !== undefined;
  const savedContent = doc.content ?? "";
  const contentDirty = hasTextContent && content !== savedContent;
  /* TEMA e Descrição sujam o form. As tags são derivadas das `sources` da slice e a
     tela não as escreve — ver o comentário do campo mais abaixo. */
  const metadataDirty = category !== doc.category || description !== doc.description;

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
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ver comentário acima
  }, [doc.id]);

  // A pasta que acabou de nascer do "Criar novo tema" vira o Tema deste doc.
  useEffect(() => {
    if (!pendingCategoryId) return;
    setCategory(pendingCategoryId);
    onPendingCategoryConsumed?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só reage à chegada do id
  }, [pendingCategoryId]);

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
    if (trimmed !== doc.name) onSave?.({ ...doc, name: trimmed });
  };

  const cancelNameEdit = () => {
    setName(nameBeforeEdit);
    setIsEditingName(false);
  };

  const handleSave = () => {
    // Sem `tags`: são leitura, e mandá-las de volta daria a impressão de que a
    // gravação as leva.
    onSave?.({ ...doc, category, description });
  };

  // Descarta as edições locais do form, voltando aos valores salvos do doc.
  const handleRevert = () => {
    setCategory(doc.category);
    setDescription(doc.description);
  };

  // Persiste o conteúdo editado no modo Código (tamanho/data acompanham).
  const saveContent = () => {
    onSave?.({
      ...doc,
      content,
      size: new Blob([content]).size,
      updatedAt: new Date().toISOString().slice(0, 10),
    });
  };

  const alternadorDeVista = (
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
  );

  /**
   * Conteúdo por tipo — texto (no CodeBlock), PDF (com ou sem arquivo) ou sem
   * preview.
   *
   * O CodeBlock envolve as DUAS vistas: o cabeçalho dele é a barra de
   * ferramentas do documento (nome, contagem, baixar, alternador, copiar) e o
   * miolo é que troca. O alternador flutuava acima do bloco, longe do que ele
   * comanda; dentro do cabeçalho ele fica ao lado do copiar, que age sobre o
   * mesmo conteúdo.
   */
  const renderConteudoPorTipo = () => {
    if (hasTextContent) {
      return (
        <CodeBlock
          title={name}
          meta={`${content.split("\n").length} linhas`}
          language={doc.type === "md" ? "markdown" : "plain"}
          value={content}
          onChange={podeEditar ? setContent : undefined}
          maxHeight={520}
          /* `copyable={false}` + copiar nas actions: o alternador é o controle
             da vista e fica ancorado na ponta direita; baixar e copiar, que
             levam o mesmo conteúdo embora, ficam juntos antes dele. */
          copyable={false}
          actions={
            <>
              {onDownload && (
                <IconButton size="xs" label="Baixar" onClick={onDownload}>
                  <Download />
                </IconButton>
              )}
              <CodeBlockCopyButton value={content} />
              {alternadorDeVista}
            </>
          }
        >
          {view === "preview" ? (
            <div className="p-4">
              {content.trim() ? (
                <ChatMarkdown content={content} />
              ) : (
                <p className="text-center text-xs text-muted-foreground">
                  Documento vazio — alterne pra Código pra escrever.
                </p>
              )}
            </div>
          ) : undefined}
        </CodeBlock>
      );
    }
    if (doc.type === "pdf" && doc.url) {
      return (
        <iframe
          title={doc.name}
          src={doc.url}
          className="h-72 w-full rounded-md border border-border"
        />
      );
    }
    if (doc.type === "pdf") {
      return (
        <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
          Preview indisponível no mock — o arquivo original não está no
          navegador.
        </p>
      );
    }
    return (
      <p className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
        Sem preview pra este formato — os metadados acima seguem editáveis.
      </p>
    );
  };


  return (
    <ScrollArea className="min-h-0 flex-1">
      {/* A ficha mora numa moldura, a mesma da ficha do agente e da do squad
          (usuário, 21/09). O `p-6` daqui é a folga entre ela e a borda do
          painel; o respiro de dentro vem do próprio `DETAIL_FRAME`. E
          `SOB_A_TRILHA` continua neste bloco, que é o primeiro sob a trilha. */}
      <div className={`p-6 ${SOB_A_TRILHA}`}>
        <div className={`flex flex-col gap-4 ${DETAIL_FRAME}`}>
          {/* Linha do título: nome editável inline (padrão do canvas) à
              esquerda e Reverter/Salvar na outra ponta — no lugar de onde
              viviam o trigger do accordion Editar e o Fechar (18/09): os
              metadados agora ficam sempre visíveis, e fechar o painel é a
              Trilha do explorer, que já volta um nível. Sem Baixar aqui (19/09)
              — só sobra o do cabeçalho do bloco de código, pra quem tem
              conteúdo de texto pra baixar. */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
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
              ) : podeEditar ? (
                <button
                  type="button"
                  onClick={startNameEdit}
                  title={name}
                  className="group flex min-w-0 max-w-sm items-center gap-1.5 rounded px-1 py-0.5 text-left text-sm font-medium text-foreground transition-colors hover:bg-accent/10"
                >
                  <span className="truncate">{name}</span>
                  <Pencil className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                </button>
              ) : (
                /* Só leitura: o nome é texto, não um botão que abre um editor
                   sem para onde gravar. */
                <p
                  title={name}
                  className="min-w-0 max-w-sm truncate px-1 py-0.5 text-sm font-medium text-foreground"
                >
                  {name}
                </p>
              )}
              <div className="flex shrink-0 items-center gap-1">
                {/* Vínculos reversos: um botão com a contagem, a lista ao clicar.
                    Eram chips, que em doc muito usado viravam três linhas de
                    pílulas entre o título e o conteúdo.

                    Conta AGENTE, e o ícone é o da seção Agentes — quem abre um
                    dossiê é o agente (`dossierBindings` no corpus, `knowledgeIds`
                    na vitrine). O squad chegava junto na mesma lista sob o ícone
                    de squad, e a contagem misturava duas entidades numa só. */}
                <UsedByMenu
                  items={usedBy ?? []}
                  icon={<Zap />}
                  label="Agentes que usam este dossiê"
                  noun="agente"
                />
                {/* Reverter/Salvar cobrem TEMA e Descrição — o nome já persiste
                    sozinho na edição inline, e as Tags são leitura (não têm
                    coluna em `dossier_slice_version`). Os dois travam sem
                    mudança: Reverter não tem o que descartar, e Salvar
                    disparia um `onSave` idêntico ao já salvo. */}
                {onEditarNaBiblioteca && (
                  /* Leva ao DONO em vez de abrir um segundo editor aqui — o
                     mesmo gesto do critério no bloco 5 do plano (21/09):
                     "um modal aqui seria um segundo editor, e a biblioteca já
                     existe". Só aparece onde este painel é leitura. */
                  <Button size="xs" variant="ghost" onClick={onEditarNaBiblioteca}>
                    Editar em Dossiês
                  </Button>
                )}
                {podeEditar && (
                  <>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={handleRevert}
                      disabled={!metadataDirty}
                    >
                      Reverter
                    </Button>
                    <Button size="xs" onClick={handleSave} disabled={!metadataDirty}>
                      Salvar
                    </Button>
                  </>
                )}
                {onClose && (
                  <Button
                    size="xs"
                    variant="ghost"
                    onClick={onClose}
                    aria-label="Fechar"
                    className="size-7 p-0 text-muted-foreground"
                  >
                    <X className="size-3.5" />
                  </Button>
                )}
              </div>
            </div>

            {/* Duas colunas: Tema + Tags à esquerda, Descrição sozinha à
                direita — o grid estica as duas ao mesmo tempo (`align-items:
                stretch` do CSS Grid), então a Descrição já nasce da altura da
                pilha ao lado, e o `h-full` só entrega essa altura ao textarea. */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-x-6">
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="kdoc-category">Tema</Label>
                  <Select
                    disabled={!podeEditar}
                    value={category}
                    onValueChange={(v) => {
                      if (v === CRIAR_TEMA) {
                        onCreateFolder?.();
                        return;
                      }
                      setCategory(v);
                    }}
                  >
                    <SelectTrigger id="kdoc-category" size="sm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {onCreateFolder && (
                        <>
                          <SelectItem value={CRIAR_TEMA}>
                            <Plus className="size-3.5" />
                            Criar novo tema
                          </SelectItem>
                          <SelectSeparator />
                        </>
                      )}
                      {folderOptions.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                {/* ⚠ **Tags são LEITURA, sempre — inclusive para quem cura.** São
                    derivadas das `sources` da slice, e `dossier_slice_version` não tem
                    coluna de tags. Deixá-las editáveis ofereceria uma gravação que
                    nenhuma rota recebe, e a edição se perderia no reload — exatamente o
                    defeito que o `onSave` opcional veio fechar. A Descrição, ao
                    contrário, tem coluna própria (v4_0018) e é editável por quem cura. */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="kdoc-tags">Tags</Label>
                  <TagInput
                    id="kdoc-tags"
                    disabled
                    value={tags}
                    onChange={setTags}
                    placeholder="Das fontes da fatia"
                    className="min-h-9 py-1"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="kdoc-description">Descrição</Label>
                <Textarea
                  id="kdoc-description"
                  value={description}
                  readOnly={!podeEditar}
                  onChange={(e) => setDescription(e.target.value)}
                  className="h-full"
                />
              </div>
            </div>
          </div>

          {/* Só as ações de salvar sobraram nesta faixa: o alternador foi para o
              cabeçalho do bloco e os vínculos, para a linha do título. */}
          {hasTextContent && contentDirty && podeEditar && (
            <div className="flex items-center justify-end gap-2">
              <div className="flex shrink-0 items-center gap-1.5">
                <Button size="xs" variant="ghost" onClick={() => setContent(savedContent)}>
                  Descartar
                </Button>
                <Button size="xs" onClick={saveContent}>
                  Salvar conteúdo
                </Button>
              </div>
            </div>
          )}

          {/* Conteúdo por tipo */}
          {renderConteudoPorTipo()}

        </div>
      </div>
    </ScrollArea>
  );
}
