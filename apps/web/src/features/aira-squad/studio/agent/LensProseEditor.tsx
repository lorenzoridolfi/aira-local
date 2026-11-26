/**
 * LensProseEditor — a lente do agente em prosa, com o "/" inserindo método 🔧
 * ou dossiê 📚 como token inline (pin 18, achado da Relevance): com o slash,
 * O CAMPO DE PROSA É O FORMULÁRIO — um form separado de repertório obrigaria a
 * reescrever a prosa por baixo (Trava 3).
 *
 * Anatomia COPIADA do SlashEditor de workspaces (menu ancorado + Mention +
 * suggestion), não acoplada: lá o token é UM squad e sai da prosa; aqui são
 * N referências que FICAM na prosa — `renderText` serializa "🔧 slug" /
 * "📚 slug", exatamente a forma que o corpus escreve nos cards. A serialização
 * prosa→tabelas `## Seus instrumentos` é contrato da rota de escrita (§11);
 * daqui saem a prosa e a lista estruturada de referências.
 */

import { useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extensions";
import Mention from "@tiptap/extension-mention";
import { cn } from "@/lib/utils";

export interface LensReferenceOption {
  /** `method:<slug>` ou `dossier:<slug>` — o id do token. */
  id: string;
  kind: "method" | "dossier";
  slug: string;
  label: string;
}

export interface LensReference {
  kind: "method" | "dossier";
  slug: string;
}

interface LensProseEditorProps {
  /** Prosa inicial (persona do corpus). Texto puro; tokens novos entram pelo "/". */
  initialText: string;
  options: LensReferenceOption[];
  disabled?: boolean;
  /** A prosa serializada (tokens viram "🔧 slug"/"📚 slug") + as referências. */
  onChange: (personaText: string, references: LensReference[]) => void;
}

const MENTION_CLASS = "text-primary font-medium";

function marcador(kind: "method" | "dossier"): string {
  return kind === "method" ? "🔧" : "📚";
}

function filtrar(options: LensReferenceOption[], query: string): LensReferenceOption[] {
  const q = query.trim().toLowerCase();
  const base = q
    ? options.filter(
        (o) => o.label.toLowerCase().includes(q) || o.slug.toLowerCase().includes(q),
      )
    : options;
  return base.slice(0, 8);
}

interface MenuState {
  items: LensReferenceOption[];
  command: (item: { id: string; label: string }) => void;
}

export function LensProseEditor({
  initialText,
  options,
  disabled,
  onChange,
}: LensProseEditorProps) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [active, setActive] = useState(0);

  // Handlers do suggestion são criados uma vez — estado atual via refs
  // (mesma disciplina do SlashEditor de workspaces).
  const menuRef = useRef<MenuState | null>(null);
  const activeRef = useRef(0);
  const optionsRef = useRef(options);
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    menuRef.current = menu;
  }, [menu]);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  useEffect(() => {
    optionsRef.current = options;
    onChangeRef.current = onChange;
  });

  const editor = useEditor({
    editable: !disabled,
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        blockquote: false,
        codeBlock: false,
        horizontalRule: false,
        bold: false,
        italic: false,
        strike: false,
        code: false,
      }),
      Placeholder.configure({
        placeholder:
          "Escreva em prosa. Digite / para inserir um método ou um dossiê no meio do texto.",
      }),
      Mention.configure({
        HTMLAttributes: { class: MENTION_CLASS },
        deleteTriggerWithBackspace: true,
        // O token IMPRIME o marcador do corpus: a prosa serializada é a forma
        // de autoria ("use 🔧 market-sizing…"), não um placeholder.
        renderText: ({ node }) => String(node.attrs.label ?? node.attrs.id),
        suggestion: {
          char: "/",
          items: ({ query }) => filtrar(optionsRef.current, query),
          render: () => ({
            onStart: (props) => {
              setActive(0);
              setMenu({ items: props.items, command: props.command });
            },
            onUpdate: (props) => {
              setActive(0);
              setMenu({ items: props.items, command: props.command });
            },
            onKeyDown: (props) => {
              const m = menuRef.current;
              if (!m) return false;
              const k = props.event.key;
              if (k === "Escape") {
                setMenu(null);
                return true;
              }
              const n = m.items.length;
              if (!n) return false;
              if (k === "ArrowDown") {
                setActive((i) => (i + 1) % n);
                return true;
              }
              if (k === "ArrowUp") {
                setActive((i) => (i - 1 + n) % n);
                return true;
              }
              if (k === "Enter" || k === "Tab") {
                const item = m.items[activeRef.current % n];
                m.command({ id: item.id, label: `${marcador(item.kind)} ${item.slug}` });
                return true;
              }
              return false;
            },
            onExit: () => setMenu(null),
          }),
        },
      }),
    ],
    content: initialText
      .split("\n")
      .map((linha) => `<p>${linha.replace(/</g, "&lt;")}</p>`)
      .join(""),
    onUpdate: ({ editor }) => {
      const texto = editor.getText({ blockSeparator: "\n" }).trim();
      const referencias: LensReference[] = [];
      editor.state.doc.descendants((node) => {
        if (node.type.name === "mention") {
          const [kind, ...resto] = String(node.attrs.id).split(":");
          if ((kind === "method" || kind === "dossier") && resto.length > 0) {
            referencias.push({ kind, slug: resto.join(":") });
          }
        }
      });
      onChangeRef.current(texto, referencias);
    },
  });

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  return (
    <div
      className={cn(
        "relative w-full rounded-md border border-border bg-card p-3 text-sm text-foreground",
        "[&_.tiptap]:min-h-40 [&_.tiptap]:outline-none",
        "[&_.tiptap_p.is-editor-empty:first-child::before]:pointer-events-none [&_.tiptap_p.is-editor-empty:first-child::before]:float-left [&_.tiptap_p.is-editor-empty:first-child::before]:h-0 [&_.tiptap_p.is-editor-empty:first-child::before]:text-muted-foreground [&_.tiptap_p.is-editor-empty:first-child::before]:content-[attr(data-placeholder)]",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      {menu && menu.items.length > 0 && (
        <div
          role="listbox"
          aria-label="Inserir método ou dossiê"
          className="absolute bottom-full left-0 z-50 mb-2 w-max min-w-56 max-w-xs overflow-hidden rounded-xl border border-border bg-popover shadow-md"
        >
          <ul className="max-h-64 overflow-y-auto p-1">
            {menu.items.map((option, i) => (
              <li key={option.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active % menu.items.length}
                  onMouseDown={(e) => {
                    // onMouseDown + preventDefault: seleciona antes do blur.
                    e.preventDefault();
                    menu.command({
                      id: option.id,
                      label: `${marcador(option.kind)} ${option.slug}`,
                    });
                  }}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-sm",
                    i === active % menu.items.length && "bg-accent/10",
                  )}
                >
                  <span aria-hidden>{marcador(option.kind)}</span>
                  <span className="min-w-0 flex-1 truncate">{option.label}</span>
                  <span className="text-[10px] text-muted-foreground">
                    {option.kind === "method" ? "método" : "dossiê"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {editor && <EditorContent editor={editor} />}
    </div>
  );
}
