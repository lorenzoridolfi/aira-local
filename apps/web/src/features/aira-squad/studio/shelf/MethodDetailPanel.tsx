import { useEffect, useMemo, useState } from "react";
import { CodeXml, Download, Eye, Plus, X, Zap } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { CodeBlock, CodeBlockCopyButton } from "@aira/ui/components/code-block";
import { IconButton } from "@aira/ui/components/icon-button";
import { Label } from "@aira/ui/components/label";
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
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import { Textarea } from "@aira/ui/components/textarea";
import { ToggleGroup, ToggleGroupItem } from "@aira/ui/components/toggle-group";
import { UsedByMenu } from "@/components/shared/UsedByMenu";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import { loadModulosCorpus } from "../lib/modulos";
import { SOB_A_TRILHA } from "../../components/Moldura";
import { DETAIL_FRAME } from "../../lib/catalog-card";
import type { StudioMethod } from "../lib/studio-types";
import { ComponentesDoMetodo } from "../modulos/ComponentesDoMetodo";
import { lerMethodCard, methodCard } from "./method-card";

/** Os dois `kind` que o corpus usa hoje (`technique`/`rubric` — ver o ⚠ do
    módulo). Um terceiro no corpus entra pelo valor cru, sem cair fora do
    Select: `KIND_OPTIONS` só adiciona o rótulo, nunca filtra o que existe. */
const KIND_OPTIONS = ["technique", "rubric"];

/** Sentinela do item "Criar novo tipo": nunca vira valor do campo. */
const CRIAR_TIPO = "__criar-tipo__";

/**
 * Detalhe de um método — o card `library/knowledge/methods/<slug>.md` na mesma
 * estrutura do detalhe de dossiê: título, vínculos, toggle Preview ⇄ Código e o
 * `CodeBlock` do DS na aba de código.
 *
 * ⚠ O CORPO do card ainda não chega ao navegador — ver `method-card.ts`, que
 * remonta o `.md` com a fatia que a fixture tem. A tela diz isso em vez de
 * fingir que o card inteiro está na mão.
 *
 * Os metadados (Tipo/Modos/Descrição), o código do card e Salvar/Reverter
 * existem onde há `onSave`, sempre visíveis (sem accordion, 18/09). Desde a
 * tarde de 18/09 o Salvar da estante grava na loja do estúdio, em memória: o
 * repertório vem do repositório do motor e não há rota de escrita nesta onda,
 * e o helper diz isso. Os dois botões travam sem mudança local. `onClose` é opcional: some
 * quando quem chama já tem uma Trilha que volta um nível (a estante de
 * métodos), e aparece pra quem não tem esse degrau (o repertório do agente).
 *
 * Abas "Card" e "Componentes" (07/09): a segunda mostra os componentes do
 * entregável que o método sabe preencher (`gera:` do card), com o preview real
 * do bloco. Só aparece quando o card declara algum — um método sem `gera:` não
 * ganha uma aba vazia para explicar que não gera nada.
 */

export function MethodDetailPanel({
  method,
  onEditarNaBiblioteca,
  usedBy,
  onDownload,
  onSave,
  onClose,
  onCreateKind,
  view: viewProp,
  onViewChange,
}: {
  method: StudioMethod;
  /** Nomes de agentes com este método vinculado (chips "Usado por"). */
  usedBy?: string[];
  onDownload: () => void;
  /** Salvar os metadados. Omitido, os campos e Salvar/Reverter somem — é o
      que uma superfície só de leitura (o repertório de um agente) precisa. */
  onSave?: (next: StudioMethod) => void;
  /** Leva ao card na seção Métodos, já aberto no código. Presente só onde
      este painel é LEITURA (o repertório do agente); quem já está em Métodos
      não precisa de um botão para ir a Métodos. */
  onEditarNaBiblioteca?: () => void;
  /** Fechar o painel. Omitido, o botão some — ver o comentário do módulo. */
  onClose?: () => void;
  /** "Criar novo tipo" no Select de Tipo — mesmo gesto do "Criar novo tema"
      do detalhe de dossiê; quem chama decide a recusa (não há tipo além dos
      dois do corpus nesta onda). */
  onCreateKind?: () => void;
  /** A vista do card, controlada por quem chama. O Editar da linha do método
      abre o detalhe já no código (18/09); sem isto, abre no preview. */
  view?: "preview" | "code";
  onViewChange?: (view: "preview" | "code") => void;
}) {
  const [viewInterna, setViewInterna] = useState<"preview" | "code">("preview");
  const view = viewProp ?? viewInterna;
  const setView = (v: "preview" | "code") => {
    setViewInterna(v);
    onViewChange?.(v);
  };
  const [aba, setAba] = useState<"card" | "componentes">("card");
  const modulosCorpus = useMemo(() => loadModulosCorpus(), []);
  const componentes = method.generates ?? [];

  const [name, setName] = useState(method.name);
  const [kind, setKind] = useState(method.kind);
  const [modes, setModes] = useState<string[]>(method.modes);
  const [description, setDescription] = useState(method.description);
  const metadataDirty =
    name !== method.name ||
    kind !== method.kind ||
    description !== method.description ||
    modes.length !== method.modes.length ||
    modes.some((m, i) => m !== method.modes[i]);

  /* O código e os campos são duas vistas do MESMO rascunho (18/09). Enquanto
     ninguém escreve no código, ele é o card montado dos campos; escrevendo nele,
     o texto é o da mão, e cada versão legível devolve Tipo, Modos, nome e
     Descrição aos campos. Mexer num campo volta o código a ser montado. */
  const [cardDraft, setCardDraft] = useState<string | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const card = cardDraft ?? methodCard({ ...method, name, kind, modes, description });

  const escreverCard = (texto: string) => {
    setCardDraft(texto);
    const lido = lerMethodCard(texto, method.slug);
    if (typeof lido === "string") {
      setCardError(lido);
      return;
    }
    setCardError(null);
    setName(lido.name);
    setKind(lido.kind);
    setModes(lido.modes);
    setDescription(lido.description);
  };
  /** Um campo mudou: o código volta a ser o card montado dos campos. */
  const doCampo = () => {
    setCardDraft(null);
    setCardError(null);
  };

  // Repopula na TROCA de método (por slug) — trocar de card não pode deixar no
  // formulário o que se digitou no anterior.
  useEffect(() => {
    setName(method.name);
    setKind(method.kind);
    setModes(method.modes);
    setDescription(method.description);
    setCardDraft(null);
    setCardError(null);
    setAba("card");
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ver comentário acima
  }, [method.slug]);

  const reverter = () => {
    setName(method.name);
    setKind(method.kind);
    setModes(method.modes);
    setDescription(method.description);
    setCardDraft(null);
    setCardError(null);
  };

  const salvar = () => {
    if (!onSave) return;
    onSave({ ...method, name, kind, modes, description });
    setCardDraft(null);
  };

  return (
    <ScrollArea className="min-h-0 flex-1">
      {/* A ficha mora numa moldura, a mesma da ficha do agente e da do squad
          (usuário, 21/09). O `p-6` daqui é a folga entre ela e a borda do
          painel; o respiro de dentro vem do próprio `DETAIL_FRAME`. E
          `SOB_A_TRILHA` continua neste bloco, que é o primeiro sob a trilha. */}
      <div className={`p-6 ${SOB_A_TRILHA}`}>
        <div className={`flex flex-col gap-4 ${DETAIL_FRAME}`}>
          {/* Linha do título, sem edição inline: o nome muda pela linha `# ` do
              código do card, e o título mostra o nome salvo. */}
          <div className="flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <span
                title={method.name}
                className="min-w-0 truncate px-1 py-0.5 text-sm font-medium text-foreground"
              >
                {method.name}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                {/* Mesmo botão do detalhe de dossiê — aqui o ícone é o dos Agentes,
                    que é quem declara o método. */}
                <UsedByMenu
                  items={usedBy ?? []}
                  icon={<Zap />}
                  label="Agentes que usam este método"
                  noun="agente"
                />
                {onEditarNaBiblioteca && (
                  /* Leva ao DONO em vez de abrir um segundo editor aqui — o
                     mesmo gesto do critério no bloco 5 do plano (21/09):
                     "um modal aqui seria um segundo editor, e a biblioteca já
                     existe". Só aparece onde este painel é leitura. */
                  <Button size="xs" variant="ghost" onClick={onEditarNaBiblioteca}>
                    Editar em Métodos
                  </Button>
                )}
                {onSave && (
                  <>
                    {/* Os dois travam sem mudança: Reverter não tem o que
                        descartar, e Salvar disparia um `onSave` idêntico. */}
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={reverter}
                      disabled={!metadataDirty && cardDraft === null}
                    >
                      Reverter
                    </Button>
                    {/* Código ilegível trava o Salvar: a faixa de erro do bloco diz o quê. */}
                    <Button size="xs" onClick={salvar} disabled={!metadataDirty || cardError !== null}>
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

            {onSave && (
              <div>
                {/* Mesma estrutura do detalhe de dossiê (19/09): Tipo + Modos à
                    esquerda, Descrição sozinha à direita, esticada pela mesma
                    altura via `align-items: stretch` do grid + `h-full`. */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-x-6">
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="method-kind">Tipo</Label>
                      <Select
                        value={kind}
                        onValueChange={(v) => {
                          if (v === CRIAR_TIPO) {
                            onCreateKind?.();
                            return;
                          }
                          setKind(v);
                          doCampo();
                        }}
                      >
                        <SelectTrigger id="method-kind" size="sm" className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {onCreateKind && (
                            <>
                              <SelectItem value={CRIAR_TIPO}>
                                <Plus className="size-3.5" />
                                Criar novo tipo
                              </SelectItem>
                              <SelectSeparator />
                            </>
                          )}
                          {/* `kind` cru entra na lista mesmo sem estar nas
                              opções conhecidas — nunca some do Select. */}
                          {(KIND_OPTIONS.includes(kind) ? KIND_OPTIONS : [kind, ...KIND_OPTIONS]).map(
                            (k) => (
                              <SelectItem key={k} value={k}>
                                {k}
                              </SelectItem>
                            ),
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="method-modes">Modos</Label>
                      <TagInput
                        id="method-modes"
                        value={modes}
                        onChange={(next) => {
                          setModes(next);
                          doCampo();
                        }}
                        placeholder="Ex: inquiry, synthesis"
                        className="min-h-9 py-1"
                      />
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="method-description">Descrição</Label>
                    <Textarea
                      id="method-description"
                      value={description}
                      onChange={(e) => {
                        setDescription(e.target.value);
                        doCampo();
                      }}
                      className="h-full"
                    />
                  </div>
                </div>
                {/* Desde 22/10 o Salvar grava na biblioteca (`PUT /squad/v1/methods`): o aviso
                    de que só valia nesta aba saiu. O que a ficha não edita fica como está. */}
                <p className="mt-2 text-tiny text-muted-foreground">
                  Salvar grava o nome, o tipo, os modos e a descrição. As instruções do
                  método ficam como estão.
                </p>
              </div>
            )}
          </div>

          {componentes.length > 0 && (
            <Tabs value={aba} onValueChange={(v) => v && setAba(v as "card" | "componentes")}>
              <TabsList variant="text" size="xs" aria-label="Vistas do método">
                <TabsTrigger value="card">Card</TabsTrigger>
                <TabsTrigger value="componentes">Componentes · {componentes.length}</TabsTrigger>
              </TabsList>
            </Tabs>
          )}

          {aba === "componentes" ? (
            <div className="rounded-lg border border-border bg-popover">
              <ComponentesDoMetodo methodSlug={method.slug} corpus={modulosCorpus} />
            </div>
          ) : (
          /* Um bloco só para as duas vistas: o cabeçalho é a barra de ferramentas
              do card (nome, contagem, baixar, alternador, copiar) e o miolo é que
              troca — igual ao detalhe de dossiê. */
          <div className="flex flex-col gap-2">
            <CodeBlock
              title={`${method.slug}.md`}
              meta={`${card.split("\n").length} linhas`}
              language="markdown"
              value={card}
              /* Editável só onde há onde salvar: o repertório do agente só lê. */
              onChange={onSave ? escreverCard : undefined}
              error={cardError}
              maxHeight={520}
              /* Ver o mesmo par no detalhe de dossiê: o alternador é o controle
                 da vista e ancora na ponta direita; baixar e copiar ficam antes. */
              copyable={false}
              actions={
                <>
                  <IconButton size="xs" label="Baixar" onClick={onDownload}>
                    <Download />
                  </IconButton>
                  <CodeBlockCopyButton value={card} />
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
                </>
              }
            >
              {view === "preview" ? (
                <div className="p-4">
                  <ChatMarkdown content={`# ${name}\n\n${description}`} />
                </div>
              ) : undefined}
            </CodeBlock>
            <p className="text-tiny text-muted-foreground">
              O corpo do card vem do repositório do motor e ainda não chega ao
              navegador. Aqui estão o frontmatter e o resumo.
            </p>
          </div>
          )}
        </div>
      </div>
    </ScrollArea>
  );
}
