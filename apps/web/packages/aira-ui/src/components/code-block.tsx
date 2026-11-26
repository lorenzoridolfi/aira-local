"use client";

import * as React from "react";
import { Check, ChevronDown, ChevronRight, Copy, Pencil } from "lucide-react";

import { cn } from "../lib/utils";
import { Badge } from "./badge";
import { IconButton } from "./icon-button";
import {
  CODE_TOKEN_CLASS,
  tokenizeCode,
  type CodeLanguage,
  type CodeLineTokens,
  type CodeTokenizer,
} from "./code-block-highlight";

export type { CodeLanguage, CodeToken, CodeTokenizer } from "./code-block-highlight";

/**
 * CodeBlock — visualizador (e editor) de código no estilo GitHub: numeração de
 * linha, realce, faixa acesa por âncora e cópia. `CodeSurface` é o mesmo miolo
 * sem moldura nem cabeçalho, para compor dentro de um Accordion, Dialog ou
 * qualquer casca que já tenha o próprio título.
 *
 * ## As três camadas
 *
 *   1. faixas de fundo — a linha ancorada e a linha do cursor;
 *   2. a numeração (grudada à esquerda) e o `<pre>` realçado;
 *   3. um `<textarea>` transparente por cima, do tamanho exato do texto.
 *
 * O truque é o de todo editor-em-textarea: quem pinta não é quem recebe as
 * teclas. O texto do textarea é transparente e só o cursor aparece, então
 * clicar numa linha põe o cursor onde parece — e a numeração, que vive na
 * camada de baixo, não some enquanto se digita.
 *
 * ## Por que ele é barato
 *
 *   - **numeração = 1 nó.** Um `<pre>` com os números separados por `\n` e
 *     `text-right`, não uma `<div>` por linha.
 *   - **faixas = 2 nós.** A altura da linha é fixa (ver `CODE_SIZE`), então a
 *     posição de cada faixa é aritmética — não há uma faixa por linha.
 *   - **repintura por linha.** `CodeLine` é memoizado e o tokenizador devolve a
 *     MESMA referência para linha que não mudou: digitar num arquivo de 2000
 *     linhas re-renderiza uma linha.
 *   - **só leitura não monta textarea.** Nenhum debounce, nenhum rastreio de
 *     cursor — é o modo usado na maioria das telas.
 *
 * ## O cabeçalho é a barra de ferramentas
 *
 * `actions` entra à esquerda do copiar, e `children` substitui o miolo. É assim
 * que um par Preview ⇄ Código vive num bloco SÓ: o alternador fica ao lado do
 * copiar, que age sobre o mesmo conteúdo, em vez de flutuar acima da moldura.
 *
 * ## Modos de edição
 *
 *   - só leitura: passe apenas `value`.
 *   - controlado: `value` + `onChange` — quem chama é dono do texto.
 *   - rascunho local: `value` + `onCommit` — o componente segura as teclas e
 *     entrega o texto depois de `commitDelay`, no blur e ao desmontar. É o modo
 *     certo quando quem recebe canoniza o texto (aspas, dobra de linha):
 *     reescrever o campo a cada tecla moveria o cursor debaixo da mão.
 *   - editar e salvar (só `CodeBlock`): `value` + `onSave`. O bloco nasce em
 *     leitura e ganha Editar à direita do copiar; Editar abre o bloco e o torna
 *     escrevível, e o botão vira Salvar. `onSave` devolve uma frase de erro para
 *     ficar em edição com a faixa de erro, ou nada para voltar à leitura.
 *
 * ## Recolhível é acordeão
 *
 * Com `collapsible`, o cabeçalho INTEIRO é o alvo (usuário, 18/09): o hover
 * acende a linha toda, o clique em qualquer ponto dela que não seja outro botão
 * abre e fecha, e o chevron perde o hover e o tooltip próprios — ele continua
 * botão, com `aria-expanded`, para quem navega por teclado. As ações do
 * cabeçalho só aparecem com o ponteiro na linha ou o foco dentro dela; em edição
 * ficam à vista, porque o Salvar não pode sumir.
 */

// ── Métrica ───────────────────────────────────────────────────────────────
/**
 * Altura da linha em px E a classe que a produz, lado a lado de propósito: a
 * aritmética das faixas e o CSS do texto TÊM de sair da mesma fonte, ou a faixa
 * descola do texto conforme se desce no arquivo.
 */
const CODE_SIZE = {
  sm: { px: 18, text: "text-tiny", leading: "leading-[18px]" },
  md: { px: 20, text: "text-xs", leading: "leading-5" },
} as const;

export type CodeBlockSize = keyof typeof CODE_SIZE;

/** Respiro vertical do miolo. Entra na conta do topo das faixas. */
const PAD_Y = 8;

/**
 * Métrica do texto de código — declarada em CADA camada, nunca herdada.
 *
 * ⚠️ Herdar não funciona aqui: o preset do DS traz
 * `h4, p, span, div, li, a, button, input, label, small { font-family: var(--font-inter) }`
 * (tailwind-preset.css). É um seletor de TIPO, que casa direto com cada `span`
 * descendente e por isso vence a herança do `font-mono` do pai — enquanto o
 * `textarea`, fora dessa lista, continua monoespaçado.
 *
 * Sem o `[&_span]:font-mono` o resultado media 82 caracteres em 475px na camada
 * pintada (Inter) e 541px no textarea (mono): o clique caía pela régua de uma
 * fonte e o cursor era desenhado pela da outra.
 */
const CODE_METRIC = {
  sm: `font-mono ${CODE_SIZE.sm.text} ${CODE_SIZE.sm.leading} [&_span]:font-mono`,
  md: `font-mono ${CODE_SIZE.md.text} ${CODE_SIZE.md.leading} [&_span]:font-mono`,
} satisfies Record<CodeBlockSize, string>;

/** Padding horizontal do texto — idêntico no `<pre>` e no `<textarea>`. */
const TEXT_PAD = "pr-4 pl-1";

/* `useLayoutEffect` avisa no servidor e o catálogo (Astro) renderiza no build. */
const useIsoLayoutEffect =
  typeof window === "undefined" ? React.useEffect : React.useLayoutEffect;

// ── Hooks ─────────────────────────────────────────────────────────────────
function useLatestRef<T>(value: T) {
  const ref = React.useRef(value);
  React.useEffect(() => {
    ref.current = value;
  });
  return ref;
}

/**
 * Entrega o texto depois que a mão para: no `delay`, no blur e ao desmontar.
 * Meia palavra costuma ser sintaxe inválida — quem recebe espera a pausa.
 */
function useDeferredCommit(commit: ((value: string) => void) | undefined, delay: number) {
  const latest = useLatestRef(commit);
  const pending = React.useRef<string | null>(null);
  const timer = React.useRef<number | undefined>(undefined);

  const flush = React.useCallback(() => {
    if (timer.current !== undefined) {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    }
    const value = pending.current;
    if (value === null) return;
    pending.current = null;
    latest.current?.(value);
  }, [latest]);

  const schedule = React.useCallback(
    (value: string) => {
      pending.current = value;
      if (timer.current !== undefined) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, delay);
    },
    [delay, flush],
  );

  // Recolher o card ou trocar de aba desmonta o bloco: limpar só o timer
  // engoliria a última tecla.
  React.useEffect(() => () => flush(), [flush]);

  return { schedule, flush };
}

function useCopy(read: () => string, resetDelay = 1600) {
  const [copied, setCopied] = React.useState(false);
  const latest = useLatestRef(read);
  const timer = React.useRef<number | undefined>(undefined);
  const alive = React.useRef(true);

  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current !== undefined) window.clearTimeout(timer.current);
    };
  }, []);

  const copy = React.useCallback(() => {
    const written = navigator.clipboard?.writeText(latest.current());
    if (!written) return;
    void written.then(
      () => {
        if (!alive.current) return;
        setCopied(true);
        if (timer.current !== undefined) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          if (alive.current) setCopied(false);
        }, resetDelay);
      },
      () => undefined,
    );
  }, [latest, resetDelay]);

  return [copied, copy] as const;
}

function useControllable(
  value: boolean | undefined,
  fallback: boolean,
  onChange?: (next: boolean) => void,
) {
  const [uncontrolled, setUncontrolled] = React.useState(fallback);
  const latest = useLatestRef(onChange);
  const controlled = value !== undefined;

  const set = React.useCallback(
    (next: boolean) => {
      if (!controlled) setUncontrolled(next);
      latest.current?.(next);
    },
    [controlled, latest],
  );

  return [controlled ? value : uncontrolled, set] as const;
}

// ── Linha pintada ─────────────────────────────────────────────────────────
/* Memoizado e sem wrapper: os tokens saem direto no `<pre>` com um `\n` no fim.
   Uma linha que não mudou desiste do render — é o que segura o custo de digitar
   em arquivo grande. */
const CodeLine = React.memo(function CodeLine({ tokens }: { tokens: CodeLineTokens }) {
  return (
    <>
      {tokens.map((token, i) => (
        <span key={i} className={CODE_TOKEN_CLASS[token.k]}>
          {token.t}
        </span>
      ))}
      {"\n"}
    </>
  );
});

// ── CodeSurface ───────────────────────────────────────────────────────────
export interface CodeSurfaceProps {
  /** O texto. Fonte da verdade em todos os modos; ver "Modos de edição". */
  value: string;
  /** Realce embutido. Ignorado quando `tokenize` é passado. */
  language?: CodeLanguage;
  /** Realce próprio. Memoize a função — ela entra na lista do `useMemo`. */
  tokenize?: CodeTokenizer;
  /** Cada tecla. Presente ⇒ bloco editável e controlado por quem chama. */
  onChange?: (value: string) => void;
  /** Texto pronto (depois de `commitDelay`, no blur, ao desmontar). */
  onCommit?: (value: string) => void;
  commitDelay?: number;
  /** Força só leitura mesmo com `onChange`/`onCommit`. */
  readOnly?: boolean;
  /** Erro de quem leu o texto de volta. Vira uma faixa com `role="alert"`. */
  error?: string | null;
  /** Faixa acesa, `[primeira, última]` em base 1 sobre `value`. */
  highlight?: readonly [number, number] | null;
  /** Rola até a faixa acesa quando ela muda. */
  scrollToHighlight?: boolean;
  /** Muda para rolar de novo até a MESMA faixa (duas seções, uma faixa só). */
  scrollKey?: string | number;
  showLineNumbers?: boolean;
  /** Número da primeira linha. Só desloca a numeração, não o `highlight`. */
  startLine?: number;
  size?: CodeBlockSize;
  /** Passa a rolar na vertical a partir desta altura. */
  maxHeight?: number | string;
  /** Nome acessível da região (e do campo, quando editável). */
  label?: string;
  className?: string;
}

/**
 * O miolo do CodeBlock, sem moldura nem cabeçalho — para compor dentro de um
 * Accordion, Dialog, Drawer ou qualquer casca que já tenha o próprio título.
 */
export function CodeSurface({
  value,
  language = "plain",
  tokenize,
  onChange,
  onCommit,
  commitDelay = 400,
  readOnly = false,
  error = null,
  highlight = null,
  scrollToHighlight = false,
  scrollKey,
  showLineNumbers = true,
  startLine = 1,
  size = "md",
  maxHeight,
  label,
  className,
}: CodeSurfaceProps) {
  const editable = !readOnly && (onChange !== undefined || onCommit !== undefined);

  /* Rascunho local: enquanto o autor escreve, é ele que manda. Reescrever o
     campo com o texto canônico a cada tecla válida moveria o cursor no meio da
     digitação. Enquanto ninguém digitou, `value` passa direto. */
  const [draft, setDraft] = React.useState<string | null>(null);
  const text = onChange ? value : (draft ?? value);

  const metric = CODE_METRIC[size];
  const lineHeight = CODE_SIZE[size].px;

  const lines = React.useMemo(() => text.split("\n"), [text]);
  const tokens = React.useMemo(
    () => (tokenize ? tokenize(lines) : tokenizeCode(lines, language)),
    [lines, language, tokenize],
  );

  const gutter = React.useMemo(() => {
    const out: string[] = new Array(lines.length);
    for (let i = 0; i < lines.length; i += 1) out[i] = String(startLine + i);
    return out.join("\n");
  }, [lines.length, startLine]);
  const gutterWidth = String(startLine + lines.length - 1).length;

  const { schedule, flush } = useDeferredCommit(onCommit, commitDelay);

  const field = React.useRef<HTMLTextAreaElement | null>(null);
  const band = React.useRef<HTMLDivElement | null>(null);
  const [cursorLine, setCursorLine] = React.useState<number | null>(null);
  /** Seleção a restaurar depois de uma edição feita pelo componente (o Tab). */
  const caret = React.useRef<number | null>(null);

  // A LINHA, não o par: `highlight` costuma ser um array novo a cada render, e
  // depender dele rolaria a tela a cada repintura — inclusive com a mão no
  // scroll.
  const from = highlight?.[0] ?? null;
  const to = highlight?.[1] ?? null;

  React.useEffect(() => {
    if (!scrollToHighlight || from === null) return;
    band.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [scrollToHighlight, from, to, scrollKey]);

  useIsoLayoutEffect(() => {
    const at = caret.current;
    if (at === null || !field.current) return;
    caret.current = null;
    field.current.setSelectionRange(at, at);
  }, [text]);

  /* Contando `\n` num laço, não com `slice().split()`: o caminho ingênuo aloca
     uma cópia do texto ATÉ o cursor e um array de linhas a cada tecla e a cada
     seta — num arquivo grande com o cursor no fim, isso é lixo por keystroke. */
  const markLine = (el: HTMLTextAreaElement) => {
    const at = el.selectionStart;
    const { value: current } = el;
    let n = 1;
    for (let i = 0; i < at; i += 1) if (current.charCodeAt(i) === 10) n += 1;
    setCursorLine(n);
  };

  const write = (next: string) => {
    if (onChange) onChange(next);
    else setDraft(next);
    if (onCommit) schedule(next);
  };

  const body = (
    <div className="relative min-w-max bg-inherit" style={{ paddingBlock: PAD_Y }}>
      {/* 1. faixas — duas caixas posicionadas por aritmética, não uma por linha. */}
      {from !== null && (
        <div
          ref={band}
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bg-info/10"
          style={{
            top: PAD_Y + (from - 1) * lineHeight,
            height: ((to ?? from) - from + 1) * lineHeight,
          }}
        />
      )}
      {cursorLine !== null && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bg-muted/60"
          style={{ top: PAD_Y + (cursorLine - 1) * lineHeight, height: lineHeight }}
        />
      )}

      <div className="relative flex bg-inherit">
        {/* 2a. numeração — um único `<pre>`, grudado à esquerda para sobreviver
            ao scroll horizontal e presente também durante a edição. */}
        {showLineNumbers && (
          <pre
            aria-hidden
            data-slot="code-gutter"
            className={cn(
              "sticky left-0 z-20 m-0 shrink-0 select-none bg-inherit px-3 text-right whitespace-pre",
              /* `--card` é translúcido (30%) nos dois temas, então herdar a cor não
                 basta: o código que rola por baixo aparecia através da numeração
                 (medido em 18/09, com o cursor rolando o bloco em edição). A
                 camada de baixo é o mesmo card sobre o fundo da página, opaca. */
              "before:pointer-events-none before:absolute before:inset-0 before:-z-10",
              "before:[background:linear-gradient(var(--color-card),var(--color-card)),var(--color-background)]",
              metric,
              "text-muted-foreground/70",
            )}
            style={{ minWidth: `calc(${gutterWidth}ch + 1.5rem)` }}
          >
            {gutter}
          </pre>
        )}

        {/* `w-max` e não `flex-1`: a coluna mede exatamente o texto pintado, e é
            dela que o textarea tira a largura. Numa caixa mais estreita que o
            conteúdo o textarea rolaria por dentro e o cursor descolaria do
            texto. */}
        <div className="relative w-max">
          {/* 2b. o texto realçado — quem pinta. Fica legível para leitor de tela
              no modo leitura; com textarea, é ele que carrega o texto. */}
          <pre
            aria-hidden={editable || undefined}
            data-slot="code-text"
            className={cn("m-0 whitespace-pre", metric, TEXT_PAD)}
          >
            {tokens.map((line, i) => (
              <CodeLine key={i} tokens={line} />
            ))}
          </pre>

          {/* 3. quem recebe as teclas. */}
          {editable && (
            <textarea
              ref={field}
              data-slot="code-input"
              aria-label={label}
              aria-invalid={error ? true : undefined}
              value={text}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              wrap="off"
              className={cn(
                "absolute inset-0 h-full w-full resize-none overflow-hidden border-0 bg-transparent p-0 outline-none",
                metric,
                TEXT_PAD,
                "whitespace-pre text-transparent caret-foreground selection:bg-primary/30",
              )}
              onChange={(e) => {
                write(e.target.value);
                markLine(e.target);
              }}
              onSelect={(e) => markLine(e.currentTarget)}
              onFocus={(e) => markLine(e.currentTarget)}
              onBlur={() => {
                setCursorLine(null);
                flush();
              }}
              onKeyDown={(e) => {
                // Escape devolve o foco à página: sem essa saída o Tab abaixo
                // prenderia quem navega por teclado dentro do editor.
                if (e.key === "Escape") {
                  e.currentTarget.blur();
                  return;
                }
                if (e.key !== "Tab" || e.shiftKey) return;
                e.preventDefault();
                const el = e.currentTarget;
                const { selectionStart: start, selectionEnd: end, value: current } = el;
                caret.current = start + 2;
                write(`${current.slice(0, start)}  ${current.slice(end)}`);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div data-slot="code-surface" className={cn("bg-card", className)}>
      <div
        data-slot="code-scroll"
        /* `bg-inherit` até a numeração: ela é `sticky` e o código passa POR
           BAIXO dela na rolagem horizontal — precisa ser opaca na cor desta
           superfície, seja qual for. Cada nível tem de repetir o `bg-inherit`
           porque `inherit` pega o valor computado do pai, e um `div` sem fundo
           computa `transparent`. */
        className={cn(
          "bg-inherit",
          "overflow-x-auto",
          maxHeight !== undefined && "overflow-y-auto",
        )}
        style={maxHeight !== undefined ? { maxHeight } : undefined}
        /* Região rolável precisa de foco de teclado quando não há campo dentro
           dela — sem isso, quem navega por teclado não alcança o scroll. */
        {...(editable ? {} : { tabIndex: 0, role: "group", "aria-label": label })}
      >
        {body}
      </div>
      {error && (
        <p
          role="alert"
          data-slot="code-error"
          className="border-t border-border bg-destructive/5 px-3 py-1.5 text-tiny text-destructive"
        >
          {error}
        </p>
      )}
    </div>
  );
}

// ── CodeBlockCopyButton ───────────────────────────────────────────────────
/**
 * O copiar do cabeçalho, avulso.
 *
 * O `CodeBlock` já o desenha sozinho, sempre na ponta direita. Quem quiser
 * outra ordem — o alternador de vista ancorado à direita, por exemplo — passa
 * `copyable={false}` e monta as `actions` na ordem que quiser, com este botão
 * no meio delas.
 */
export function CodeBlockCopyButton({
  value,
  label = "Copiar",
  copiedLabel = "Copiado",
}: {
  /** O texto que vai para a área de transferência. */
  value: string;
  label?: string;
  copiedLabel?: string;
}) {
  const [copied, copy] = useCopy(() => value);
  return (
    <IconButton size="xs" label={copied ? copiedLabel : label} onClick={copy}>
      {copied ? <Check /> : <Copy />}
    </IconButton>
  );
}

// ── CodeBlock ─────────────────────────────────────────────────────────────
export interface CodeBlockProps extends Omit<CodeSurfaceProps, "className"> {
  /** Nome do arquivo ou do trecho. String vira o nome acessível dos botões. */
  title?: React.ReactNode;
  /** Selo curto ao lado do título (ex.: "front matter"). */
  badge?: React.ReactNode;
  /** Linha discreta de contexto (ex.: "92 linhas · usado por 4 squads"). */
  meta?: React.ReactNode;
  /** Botões extras à direita, antes do copiar. */
  actions?: React.ReactNode;
  /** `card` desenha borda e fundo; `plain` entrega só o cabeçalho e o código. */
  frame?: "card" | "plain";
  /** Mostra o chevron e deixa o próprio bloco abrir e fechar. */
  collapsible?: boolean;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  copyable?: boolean;
  /** Rótulo do copiar — vira o tooltip E o `aria-label`. Curto de propósito. */
  copyLabel?: string;
  /**
   * Presente ⇒ Editar à direita do copiar, que alterna com Salvar. Recebe o
   * texto escrito; devolva uma frase de erro para continuar em edição (ela vira
   * a faixa `role="alert"`), ou nada para voltar à leitura.
   */
  onSave?: (value: string) => string | null | void;
  /** Avisado ao entrar e ao sair da edição de `onSave`. */
  onEditingChange?: (editing: boolean) => void;
  /**
   * Corpo alternativo. Sem isto o bloco mostra o código; com isto, o cabeçalho
   * continua sendo a barra de ferramentas do documento e o miolo é seu — é como
   * um par Preview ⇄ Código vive no MESMO bloco, com o alternador entre as
   * `actions` do cabeçalho em vez de flutuando acima dele.
   */
  children?: React.ReactNode;
  className?: string;
  surfaceClassName?: string;
  headerClassName?: string;
}

/**
 * O bloco com moldura e cabeçalho — o card de arquivo do estilo GitHub.
 *
 * Dentro de um Accordion, deixe `collapsible` de fora (quem abre e fecha é o
 * trigger) e use `frame="plain"`, ou monte só o `CodeSurface` no
 * `AccordionContent`.
 */
export function CodeBlock({
  title,
  badge,
  meta,
  actions,
  frame = "card",
  collapsible = false,
  open,
  defaultOpen = true,
  onOpenChange,
  copyable = true,
  copyLabel = "Copiar",
  onSave,
  onEditingChange,
  children,
  className,
  surfaceClassName,
  headerClassName,
  ...surface
}: CodeBlockProps) {
  const [isOpen, setOpen] = useControllable(open, defaultOpen, onOpenChange);
  const bodyId = React.useId();

  /* O rascunho de `onSave`: `null` é leitura. Nasce do `value` ao clicar em
     Editar e só volta para quem chama no Salvar. */
  const [draft, setDraft] = React.useState<string | null>(null);
  const [saveError, setSaveError] = React.useState<string | null>(null);
  const editing = draft !== null;

  const startEditing = () => {
    setDraft(surface.value);
    setSaveError(null);
    if (!isOpen) setOpen(true);
    onEditingChange?.(true);
  };

  const save = () => {
    if (draft === null || !onSave) return;
    const erro = onSave(draft);
    if (typeof erro === "string") {
      setSaveError(erro);
      return;
    }
    setDraft(null);
    setSaveError(null);
    onEditingChange?.(false);
  };

  const named = typeof title === "string" ? title : null;

  const hasHeader = title !== undefined || badge !== undefined || meta !== undefined ||
    actions !== undefined || collapsible || copyable || onSave !== undefined;

  return (
    <div
      data-slot="code-block"
      data-state={isOpen ? "open" : "closed"}
      className={cn(
        "bg-card",
        frame === "card" && "overflow-hidden rounded-lg border border-border",
        className,
      )}
    >
      {hasHeader && (
        /* Recolhível, o clique em qualquer ponto do cabeçalho que não seja outro
           controle abre e fecha. É atalho de ponteiro: o teclado continua no
           chevron, que é o botão com `aria-expanded`. */
        <header // NOSONAR: atalho de ponteiro; o teclado abre pelo chevron
          data-slot="code-block-header"
          onClick={
            collapsible
              ? (e) => {
                  const alvo = e.target as HTMLElement;
                  /* Menu em portal (o ⋮ das actions) sobe pela árvore do React
                     até aqui sem estar dentro do cabeçalho no DOM. */
                  if (!e.currentTarget.contains(alvo)) return;
                  if (alvo.closest("button, a, input, textarea, select")) return;
                  setOpen(!isOpen);
                }
              : undefined
          }
          className={cn(
            "flex flex-wrap items-center gap-x-2 gap-y-1 bg-muted/40 px-2 py-1.5",
            isOpen && "border-b border-border",
            collapsible &&
              "group/code-header cursor-pointer transition-colors hover:bg-accent/10 dark:hover:bg-accent/20",
            headerClassName,
          )}
        >
          {collapsible && (
            /* Sem hover nem tooltip próprios: quem acende é a linha inteira. */
            <IconButton
              size="xs"
              label={isOpen ? "Recolher" : "Expandir"}
              tooltip={false}
              animate={false}
              aria-expanded={isOpen}
              aria-controls={bodyId}
              onClick={() => setOpen(!isOpen)}
              className="hover:bg-transparent hover:text-secondary-foreground dark:hover:bg-transparent"
            >
              {isOpen ? <ChevronDown /> : <ChevronRight />}
            </IconButton>
          )}

          {title !== undefined && (
            <span className="truncate font-mono text-xs font-medium text-foreground">
              {title}
            </span>
          )}
          {badge !== undefined && (
            <Badge variant="secondary" size="2xs">
              {badge}
            </Badge>
          )}
          {meta !== undefined && <span className="text-tiny text-muted-foreground">{meta}</span>}

          {(actions !== undefined || copyable || onSave !== undefined) && (
            <div
              className={cn(
                "ml-auto flex shrink-0 items-center gap-0.5",
                collapsible &&
                  !editing &&
                  "opacity-0 transition-opacity group-hover/code-header:opacity-100 focus-within:opacity-100",
              )}
            >
              {actions}
              {copyable && <CodeBlockCopyButton value={draft ?? surface.value} label={copyLabel} />}
              {onSave &&
                (editing ? (
                  <IconButton size="xs" label="Salvar" onClick={save}>
                    <Check />
                  </IconButton>
                ) : (
                  <IconButton size="xs" label="Editar" onClick={startEditing}>
                    <Pencil />
                  </IconButton>
                ))}
            </div>
          )}
        </header>
      )}

      {isOpen && (
        <div id={bodyId} className="bg-inherit">
          {/* Sem `bg-inherit` no CodeSurface: ele pinta o próprio fundo (o mesmo
              `bg-card` do bloco) e é dele que a numeração herda a cor. Trocar o
              fundo do bloco pede trocar os dois — `className` e
              `surfaceClassName`. Em edição o miolo é sempre o código, mesmo com
              `children`: é o texto que se escreve. */}
          {editing ? (
            <CodeSurface
              {...surface}
              value={draft}
              onChange={setDraft}
              onCommit={undefined}
              readOnly={false}
              error={saveError ?? surface.error}
              label={surface.label ?? (named ? `Código de ${named}` : undefined)}
              className={surfaceClassName}
            />
          ) : children === undefined ? (
            <CodeSurface
              {...surface}
              label={surface.label ?? (named ? `Código de ${named}` : undefined)}
              className={surfaceClassName}
            />
          ) : (
            children
          )}
        </div>
      )}
    </div>
  );
}
