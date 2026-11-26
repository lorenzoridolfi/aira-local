import { useState, useRef, useEffect, useImperativeHandle, forwardRef } from "react";
import { ArrowUp, UploadCloud, ClipboardPen, ChevronDown, Check, X } from "lucide-react";
import { CirclePile } from "@/components/icons/circle-pile";
import { cn } from "@/lib/utils";
import { useTokenCounter } from "@/hooks/use-token-counter";
import { Button } from "@aira/ui/components/button";
import { Chip } from "@aira/ui/components/chip";
import { Popover, PopoverContent, PopoverTrigger } from "@aira/ui/components/popover";
import { MOCK_RESEARCHES } from "@/mocks"; // @mock — troca de pesquisa qualitativa
import { AttachmentMenu } from "./attachments/AttachmentMenu";
import { AttachmentChip } from "./attachments/AttachmentChip";
import { useFileDropZone } from "./attachments/use-file-drop-zone";
import type { AttachmentRef, ChipStatus } from "./attachments/types";
import { SlashMenu } from "./SlashMenu";
import { SlashEditor, type SlashEditorHandle } from "./SlashEditor";
import { useSlashCommands, type SlashCommandOption } from "./use-slash-commands";

export type { SlashCommandOption };

/** Pesquisa qualitativa vinculada ao espaço (chip de troca). Recurso do web
    (ausente no web-demo) preservado no port. */
interface FocusedResearch {
  id: string;
  title: string;
}

interface PromptBarProps {
  onSubmit?: (text: string, attachments?: AttachmentRef[]) => void;
  /** Disparado no momento do anexo (clipe ou drop), antes do envio. Usado pelo
      hub para alimentar a base "Anexos" na hora. O chip continua na barra. */
  onAttach?: (refs: AttachmentRef[]) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  /** `false` tira o "+" de anexos e a zona de soltar arquivos. É o caso da sala da
      sessão e da triagem: nenhuma rota do motor recebe anexo, então oferecer o clipe
      guardava o arquivo só no browser. Default `true`, para a home, o chat e os
      espaços não mudarem. */
  canAttach?: boolean;
  /** Habilita o menu "/" no início do input. Vazio/ausente → "/" é texto normal. */
  slashCommands?: SlashCommandOption[];
  /** Id escolhido (controlado pelo pai) — vira um chip removível acima do input. */
  slashSelectedId?: string | null;
  /** Escolha de uma opção, ou null ao limpar pelo chip. */
  onSlashSelect?: (id: string | null) => void;
  /** Editor rico (Tiptap): o "/" dispara em qualquer ponto do texto e o squad
      vira um token inline (estilo Claude). Exige slashCommands. Aditivo e opt-in:
      sem `richSlash` o PromptBar mantém exatamente o comportamento de textarea de
      antes — nada muda para os consumidores existentes. */
  richSlash?: boolean;
  /** Slot renderizado na toolbar, à direita do "+" (anexos). Usado pela home
      para o controle de modo de execução; ausente nos demais contextos. */
  toolbarSlot?: React.ReactNode;
  /** O controle do que está em andamento (o Pausar da sessão do squad), no lugar do
      enviar enquanto não há o que enviar: com o campo vazio ou a barra desabilitada.
      A pessoa digita e o enviar volta; ausente, fica o enviar de sempre. */
  stopAction?: React.ReactNode;
  /** Pesquisa qualitativa vinculada (chip acima do input com popover de troca).
      Recurso exclusivo do web, preservado no port. */
  focusedResearch?: FocusedResearch;
  onSwitchResearch?: (researchId: string) => void;
  onRemoveResearch?: () => void;
  /** Estado de cada anexo enviado, pela `AttachmentRef.id` — vira o status do
      chip (envio, etapa, falha). Ausente: os chips renderizam como antes. */
  attachmentStatus?: Record<string, ChipStatus>;
  /** Avisado quando o usuário tira um chip, para o dono cancelar o envio. */
  onRemoveAttachment?: (id: string) => void;
  /** Motivo para segurar o envio (ex.: anexos ainda em processamento). Presente,
      o Enter e o botão não enviam e o texto aparece como dica na toolbar. */
  submitBlockedReason?: string;
  /** Tipos aceitos pelo seletor de arquivo; ausente, vale o padrão do menu. */
  attachAccept?: string;
}

/** API imperativa: preencher/limpar o texto de fora (ex.: sugestões de desafio). */
export interface PromptBarHandle {
  setText: (text: string) => void;
  focus: () => void;
}

const STATIC_DEFAULT_TEXT = "Pergunte algo à Flint";

export const PromptBar = forwardRef<PromptBarHandle, PromptBarProps>(function PromptBar({
  onSubmit,
  onAttach,
  placeholder,
  disabled,
  className,
  canAttach = true,
  slashCommands,
  slashSelectedId,
  onSlashSelect,
  richSlash,
  toolbarSlot,
  stopAction,
  focusedResearch,
  onSwitchResearch,
  onRemoveResearch,
  attachmentStatus,
  onRemoveAttachment,
  submitBlockedReason,
  attachAccept,
}, ref) {
  const [inputValue, setInputValue] = useState("");
  const [attachments, setAttachments] = useState<AttachmentRef[]>([]);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editorRef = useRef<SlashEditorHandle>(null);

  // Modo rico: o "/" vira token inline (Tiptap). Exige slashCommands. Opt-in —
  // sem `richSlash` nada muda no caminho textarea já usado pelos consumidores.
  const rich = !!richSlash && !!slashCommands && slashCommands.length > 0;

  const hasContent = inputValue.trim().length > 0;
  const counter = useTokenCounter(inputValue, { maxChars: 8000 });
  const isOverLimit = counter.state === "over";
  const submitBlocked = !!submitBlockedReason;
  const canSend = hasContent && !disabled && !isOverLimit && !submitBlocked;

  const finalPlaceholder = placeholder || STATIC_DEFAULT_TEXT;
  const showStop = !!stopAction && (disabled || !hasContent);

  // Menu de barra "/" — lógica isolada em useSlashCommands; apresentação no SlashMenu.
  const slash = useSlashCommands({
    value: inputValue,
    commands: slashCommands,
    onSelect: onSlashSelect,
    onClearInput: () => setInputValue(""),
    onAfterSelect: () => requestAnimationFrame(() => textareaRef.current?.focus()),
  });
  const selectedSlash = slashCommands?.find((o) => o.id === slashSelectedId) ?? null;

  // API imperativa — o pai preenche o texto (sugestões) sem controlar o estado.
  useImperativeHandle(
    ref,
    () => ({
      setText: (text: string) => {
        if (rich) {
          editorRef.current?.setText(text);
        } else {
          setInputValue(text);
          requestAnimationFrame(() => textareaRef.current?.focus());
        }
      },
      focus: () => {
        if (rich) editorRef.current?.focus();
        else textareaRef.current?.focus();
      },
    }),
    [rich],
  );

  // Auto-resize
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "26px";
      const scrollHeight = textareaRef.current.scrollHeight;
      textareaRef.current.style.height = `${Math.min(scrollHeight, 200)}px`;
    }
  }, [inputValue]);

  const addRefs = (refs: AttachmentRef[]) => {
    setAttachments((prev) => {
      const known = new Set(prev.map((a) => a.id));
      return [...prev, ...refs.filter((r) => !known.has(r.id))];
    });
    // Alimenta a base "Anexos" do hub na hora do anexo (o consumidor deduplica).
    onAttach?.(refs);
  };
  const addFiles = (files: File[]) =>
    addRefs(
      files.map((file) => ({
        kind: "file" as const,
        id: crypto.randomUUID(),
        name: file.name,
        size: file.size,
        file,
      })),
    );
  const dropZone = useFileDropZone(addFiles);
  // Sem anexo, a barra não é zona de soltar: nada de overlay nem de handlers.
  const isDragging = canAttach && dropZone.isDragging;
  const dropHandlers = canAttach ? dropZone.dropHandlers : {};

  const handleSend = () => {
    if (!canSend) return;
    onSubmit?.(inputValue, attachments.length ? attachments : undefined);
    setInputValue("");
    setAttachments([]);
    if (rich) editorRef.current?.clear();
  };

  const handleChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputValue(e.target.value);
    slash.notifyChange(e.target.value);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Menu "/" aberto captura navegação/seleção antes do envio.
    if (slash.handleKeyDown(e)) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id));
    onRemoveAttachment?.(id);
  };

  return (
    <div
      className={cn(
        "bg-popover box-border flex flex-col gap-4 items-center p-4 relative z-30 rounded-3xl",
        "border border-border shadow-sm transition-[colors,box-shadow] duration-200",
        "w-full max-w-3xl mx-auto",
        "hover:border-accent hover:shadow-md",
        "focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/30 focus-within:shadow-md",
        className
      )}
      {...dropHandlers}
    >
      {/* Pesquisa qualitativa vinculada — chip com popover de troca (recurso do
          web preservado no port; usa MOCK_RESEARCHES). */}
      {focusedResearch && (
        <div className="w-full flex items-center">
          <Popover open={switcherOpen} onOpenChange={setSwitcherOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium",
                  "border-2 border-dashed border-info/60 text-info",
                  "bg-info/10",
                  "hover:border-info hover:bg-info/15",
                  "transition-colors cursor-pointer"
                )}
              >
                <ClipboardPen className="size-3.5 shrink-0" />
                <span className="truncate max-w-[240px]">{focusedResearch.title}</span>
                <ChevronDown className="size-3 shrink-0 opacity-60" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-1.5" sideOffset={6}>
              <div className="flex flex-col">
                <p className="text-[10px] font-medium text-muted-foreground tracking-wider px-2.5 py-1.5">
                  Pesquisa qualitativa
                </p>
                {MOCK_RESEARCHES.map((research) => (
                  <button
                    key={research.id}
                    type="button"
                    className={cn(
                      "flex items-center gap-2 w-full px-2.5 py-2 rounded-md text-left text-sm",
                      "hover:bg-accent/10 transition-colors",
                      research.id === focusedResearch.id && "bg-info/10"
                    )}
                    onClick={() => {
                      if (research.id !== focusedResearch.id) {
                        onSwitchResearch?.(research.id);
                      }
                      setSwitcherOpen(false);
                    }}
                  >
                    <ClipboardPen className="size-3.5 text-info shrink-0" />
                    <span className="truncate flex-1">{research.title}</span>
                    {research.id === focusedResearch.id && (
                      <Check className="size-3.5 text-info shrink-0" />
                    )}
                  </button>
                ))}
              </div>
            </PopoverContent>
          </Popover>
          <button
            type="button"
            onClick={onRemoveResearch}
            className="ml-1 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent/10 transition-colors"
            aria-label="Remover pesquisa vinculada"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Time escolhido via "/" — chip removível (DS Chip).
          No modo rico o token é inline no texto, então o chip-acima some. */}
      {!rich && selectedSlash && (
        <div className="w-full flex items-center">
          <Chip
            variant="outline"
            action="remove"
            actionLabel="Remover time escolhido"
            icon={<CirclePile />}
            onAction={() => onSlashSelect?.(null)}
          >
            {selectedSlash.label}
          </Chip>
        </div>
      )}

      {/* Attachments */}
      {attachments.length > 0 && (
        <div className="w-full flex flex-wrap gap-1.5">
          {attachments.map((ref) => (
            <AttachmentChip
              key={ref.id}
              attachment={ref}
              onRemove={removeAttachment}
              status={attachmentStatus?.[ref.id]}
            />
          ))}
        </div>
      )}

      {/* Input */}
      <div className="w-full relative min-h-[24px]">
        {rich ? (
          // Modo rico: editor Tiptap com o "/" como token inline (estilo Claude).
          // O menu vive dentro do SlashEditor; a prosa volta via onChange.
          <SlashEditor
            ref={editorRef}
            commands={slashCommands!}
            placeholder={finalPlaceholder}
            disabled={disabled}
            onChange={setInputValue}
            onSelect={onSlashSelect}
            onSubmit={handleSend}
          />
        ) : (
          <>
            {/* Menu "/" — lista de times (ou outros destinos) acima do input */}
            {slash.open && (
              <SlashMenu
                matches={slash.matches}
                activeIndex={slash.activeIndex}
                selectedId={slashSelectedId}
                onSelect={slash.select}
                onHover={slash.setActive}
              />
            )}
            <textarea
              ref={textareaRef}
              value={inputValue}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              placeholder={finalPlaceholder}
              disabled={disabled}
              className="w-full bg-transparent border-0 outline-none focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-0 resize-none text-foreground placeholder:text-muted-foreground/70 leading-relaxed overflow-hidden max-h-[200px] min-h-[24px] disabled:cursor-not-allowed disabled:opacity-50"
              style={{ height: "26px" }}
              rows={1}
            />
          </>
        )}
      </div>

      {/* Toolbar */}
      <div className="flex items-center w-full gap-3">
        {/* Esquerda: só o slot (toggle de modo). O "+" de anexos migrou pro
            cluster da direita, ao lado do enviar. */}
        {toolbarSlot}
        <div className="ml-auto flex items-center gap-3">
          {submitBlocked && (
            <span role="status" className="text-xs text-muted-foreground">
              {submitBlockedReason}
            </span>
          )}
          {counter.ratio >= 0.5 && (
            <span
              className={cn(
                "text-[10px] tabular-nums",
                counter.state === "over" && "text-destructive font-medium",
                counter.state === "warn" && "text-warning",
                counter.state === "ok" && "text-muted-foreground",
              )}
              aria-live="polite"
            >
              {counter.label}
            </span>
          )}
          {canAttach && <AttachmentMenu onAdd={addRefs} disabled={disabled} accept={attachAccept} />}
          {showStop ? (
            stopAction
          ) : (
            <Button
              onClick={handleSend}
              disabled={!canSend}
              size="icon"
              className="rounded-full"
              aria-label="Enviar mensagem"
            >
              <ArrowUp className="w-5 h-5" />
            </Button>
          )}
        </div>
      </div>

      {/* Drop overlay */}
      {isDragging && (
        <div className="absolute inset-0 bg-primary/5 border-2 border-dashed border-primary rounded-3xl z-50 flex flex-col items-center justify-center pointer-events-none">
          <UploadCloud className="size-8 text-primary mb-2" />
          <p className="text-sm text-primary font-medium">Solte os arquivos aqui</p>
        </div>
      )}
    </div>
  );
});
