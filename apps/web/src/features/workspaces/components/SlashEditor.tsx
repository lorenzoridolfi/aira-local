/**
 * SlashEditor — composer rico (Tiptap) com o menu de barra "/" como TOKEN INLINE.
 *
 * Diferente do textarea + chip-acima: aqui o "/" pode ser digitado em qualquer
 * ponto do texto (início ou após espaço, como no Claude). Ao escolher, o squad
 * vira um token inline colorido DENTRO do texto (ex.: "teste /Inovação"); o resto
 * do texto fica em volta. Apagar o token (backspace) limpa a escolha.
 *
 * A escolha do squad é derivada do próprio documento (o nó mention) e repassada
 * via onSelect — assim insert e delete ficam consistentes. A prosa (sem o token)
 * sai via onChange, pro PromptBar manter contador/envio funcionando com string.
 *
 * O dropdown reaproveita o SlashMenu (ancorado acima do input); o suggestion do
 * Tiptap só alterna o estado do menu e trata o teclado.
 */

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Placeholder } from '@tiptap/extensions';
import Mention from '@tiptap/extension-mention';
import { cn } from '@/lib/utils';
import { SlashMenu } from './SlashMenu';
import { filterSlashCommands, type SlashCommandOption } from './use-slash-commands';
import './slash-editor.css';

export interface SlashEditorHandle {
  focus: () => void;
  /** Limpa o texto+token sem disparar onSelect (uso pós-envio). */
  clear: () => void;
  /** Substitui todo o conteúdo por um texto simples (ex.: sugestão de desafio). */
  setText: (text: string) => void;
}

interface SlashEditorProps {
  /** Opções do "/" (os squads). */
  commands: SlashCommandOption[];
  placeholder?: string;
  disabled?: boolean;
  /** Prosa atual (sem o token) — a cada edição. */
  onChange?: (text: string) => void;
  /** Squad escolhido (id) ao inserir o token, ou null ao apagá-lo. */
  onSelect?: (id: string | null) => void;
  /** Enter com o menu fechado → envia. */
  onSubmit?: () => void;
  className?: string;
}

/** Bound do suggestion: as opções filtradas + o comando que insere o token. */
interface MenuState {
  items: SlashCommandOption[];
  command: (item: SlashCommandOption) => void;
}

// Token inline em cor primary (decisão de design — token é interativo).
const MENTION_CLASS = 'text-primary font-medium';

export const SlashEditor = forwardRef<SlashEditorHandle, SlashEditorProps>(function SlashEditor(
  { commands, placeholder, disabled, onChange, onSelect, onSubmit, className },
  ref
) {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [active, setActive] = useState(0);

  // Os handlers do suggestion são criados uma vez (na config do editor), então
  // leem o estado/callbacks atuais via refs em vez de closures defasadas.
  const menuRef = useRef<MenuState | null>(null);
  const activeRef = useRef(0);
  const lastSelectedRef = useRef<string | null>(null);
  const onSubmitRef = useRef(onSubmit);
  const onSelectRef = useRef(onSelect);
  const onChangeRef = useRef(onChange);
  const commandsRef = useRef(commands);

  useEffect(() => {
    menuRef.current = menu;
  }, [menu]);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  useEffect(() => {
    onSubmitRef.current = onSubmit;
    onSelectRef.current = onSelect;
    onChangeRef.current = onChange;
    commandsRef.current = commands;
  });

  const filter = useCallback(
    (query: string) => filterSlashCommands(commandsRef.current, query),
    []
  );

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
      Placeholder.configure({ placeholder: placeholder ?? '' }),
      Mention.configure({
        HTMLAttributes: { class: MENTION_CLASS },
        deleteTriggerWithBackspace: true,
        renderText: ({ node }) => `/${node.attrs.label ?? node.attrs.id}`,
        suggestion: {
          char: '/',
          items: ({ query }) => filter(query),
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
              if (k === 'Escape') {
                setMenu(null);
                return true;
              }
              const n = m.items.length;
              if (!n) return false;
              if (k === 'ArrowDown') {
                setActive((i) => (i + 1) % n);
                return true;
              }
              if (k === 'ArrowUp') {
                setActive((i) => (i - 1 + n) % n);
                return true;
              }
              if (k === 'Enter' || k === 'Tab') {
                m.command(m.items[activeRef.current % n]);
                return true;
              }
              return false;
            },
            onExit: () => setMenu(null),
          }),
        },
      }),
    ],
    editorProps: {
      attributes: { class: 'slash-editor-content' },
      handleKeyDown: (_view, event) => {
        if (menuRef.current) return false; // menu aberto → suggestion trata
        if (event.key === 'Enter' && !event.shiftKey) {
          event.preventDefault();
          onSubmitRef.current?.();
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      // Prosa sem o token (mention serializa pra vazio).
      const text = editor.getText({ textSerializers: { mention: () => '' } }).trim();
      onChangeRef.current?.(text);
      // Escolha do squad = id do nó mention no documento (ou null).
      let id: string | null = null;
      editor.state.doc.descendants((node) => {
        if (node.type.name === 'mention') id = node.attrs.id;
      });
      if (id !== lastSelectedRef.current) {
        lastSelectedRef.current = id;
        onSelectRef.current?.(id);
      }
    },
  });

  useEffect(() => {
    editor?.setEditable(!disabled);
  }, [editor, disabled]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => editor?.commands.focus(),
      clear: () => {
        // Atualiza o ref ANTES de limpar pra o onUpdate não disparar onSelect(null).
        lastSelectedRef.current = null;
        editor?.commands.clearContent(true);
      },
      setText: (text: string) => {
        // Troca o documento inteiro pelo texto (sem token). O onUpdate cuida de
        // propagar a prosa via onChange e limpar a escolha (onSelect(null)).
        editor?.chain().focus().clearContent().insertContent(text).run();
      },
    }),
    [editor]
  );

  return (
    <div
      className={cn(
        'slash-editor relative w-full text-foreground',
        disabled && 'cursor-not-allowed opacity-50',
        className
      )}
    >
      {menu && menu.items.length > 0 && (
        <SlashMenu
          matches={menu.items}
          activeIndex={active % menu.items.length}
          onSelect={(id) => {
            const item = menu.items.find((o) => o.id === id);
            if (item) menu.command(item);
          }}
          onHover={setActive}
        />
      )}
      {editor && <EditorContent editor={editor} />}
    </div>
  );
});
