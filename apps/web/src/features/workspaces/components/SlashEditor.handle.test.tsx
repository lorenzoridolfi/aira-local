import { createRef } from "react";
import { render, screen, waitFor, act, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { SlashEditor, type SlashEditorHandle } from "./SlashEditor";
import type { SlashCommandOption } from "./use-slash-commands";

/**
 * Segundo arquivo do editor. O `SlashEditor.test.tsx` existente é smoke —
 * monta e confere o `contenteditable`. Aqui ficam a API imperativa, o
 * `onUpdate` e o menu de comandos.
 *
 * ⭐ O plugin de sugestão do Tiptap PODE ser dirigido sem simular o
 * ProseMirror: `setText("/")` insere o caractere por transação real, o plugin
 * reage e o menu monta. Foi isso que destravou o teste dos handlers
 * `onStart`/`onUpdate`/`onKeyDown`/`onExit` — a primeira suposição, de que
 * seria preciso simular o plugin, estava errada.
 */

const comandos: SlashCommandOption[] = [
  { id: "squad-1", label: "Inovação" } as SlashCommandOption,
  { id: "squad-2", label: "Crise" } as SlashCommandOption,
];

function montar(over: Partial<Parameters<typeof SlashEditor>[0]> = {}) {
  const ref = createRef<SlashEditorHandle>();
  const onChange = vi.fn();
  const onSelect = vi.fn();
  const onSubmit = vi.fn();
  render(
    <SlashEditor
      ref={ref}
      commands={comandos}
      onChange={onChange}
      onSelect={onSelect}
      onSubmit={onSubmit}
      {...over}
    />,
  );
  return { ref, onChange, onSelect, onSubmit };
}

/** O `contenteditable` que o Tiptap monta. */
const area = () => document.querySelector('[contenteditable]') as HTMLElement;

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("SlashEditor — montagem", () => {
  it("expõe a área editável", async () => {
    montar();
    await waitFor(() => expect(area()).toBeTruthy());
  });

  it("desabilitado, a área não é editável", async () => {
    montar({ disabled: true });
    await waitFor(() => expect(area()).toHaveAttribute("contenteditable", "false"));
  });

  it("reabilitar volta a permitir edição", async () => {
    const ref = createRef<SlashEditorHandle>();
    const { rerender } = render(<SlashEditor ref={ref} commands={comandos} disabled />);
    await waitFor(() => expect(area()).toHaveAttribute("contenteditable", "false"));

    rerender(<SlashEditor ref={ref} commands={comandos} />);

    await waitFor(() => expect(area()).toHaveAttribute("contenteditable", "true"));
  });

  it("aplica a classe recebida no contêiner", async () => {
    const { container } = render(<SlashEditor commands={comandos} className="minha-classe" />);
    await waitFor(() => expect(container.querySelector(".minha-classe")).toBeTruthy());
  });

  it("desabilitado ganha o estilo de bloqueado", async () => {
    const { container } = render(<SlashEditor commands={comandos} disabled />);
    await waitFor(() => expect(container.querySelector(".cursor-not-allowed")).toBeTruthy());
  });

  it("não dispara envio ao montar", async () => {
    const { onSubmit } = montar();
    await waitFor(() => expect(area()).toBeTruthy());
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("SlashEditor — API imperativa", () => {
  it("setText substitui o conteúdo e propaga a prosa", async () => {
    const { ref, onChange } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());

    await act(async () => ref.current!.setText("Reduzir filas no atendimento"));

    expect(area().textContent).toContain("Reduzir filas no atendimento");
    await waitFor(() =>
      expect(onChange).toHaveBeenCalledWith("Reduzir filas no atendimento"),
    );
  });

  it("setText troca o conteúdo anterior inteiro, não concatena", async () => {
    const { ref } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());

    await act(async () => ref.current!.setText("primeiro"));
    await act(async () => ref.current!.setText("segundo"));

    expect(area().textContent).toContain("segundo");
    expect(area().textContent).not.toContain("primeiro");
  });

  it("clear esvazia o editor", async () => {
    const { ref } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await act(async () => ref.current!.setText("algum texto"));

    await act(async () => ref.current!.clear());

    expect(area().textContent?.trim()).toBe("");
  });

  it("clear NÃO reporta desseleção de squad", async () => {
    // O `lastSelectedRef` é zerado antes de limpar justamente para o
    // `onUpdate` não disparar `onSelect(null)` — limpar após enviar não é o
    // usuário desescolhendo o squad.
    const { ref, onSelect } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await act(async () => ref.current!.setText("texto"));
    onSelect.mockClear();

    await act(async () => ref.current!.clear());

    expect(onSelect).not.toHaveBeenCalled();
  });

  it("focus não quebra quando chamado", async () => {
    const { ref } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());

    expect(() => act(() => ref.current!.focus())).not.toThrow();
  });

  it("a API continua disponível após rerender", async () => {
    const ref = createRef<SlashEditorHandle>();
    const { rerender } = render(<SlashEditor ref={ref} commands={comandos} />);
    await waitFor(() => expect(ref.current).toBeTruthy());

    rerender(<SlashEditor ref={ref} commands={[comandos[0]]} />);

    expect(ref.current!.setText).toBeTypeOf("function");
    expect(ref.current!.clear).toBeTypeOf("function");
    expect(ref.current!.focus).toBeTypeOf("function");
  });
});

describe("SlashEditor — prosa reportada", () => {
  it("a prosa vem sem espaços nas pontas", async () => {
    const { ref, onChange } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());

    await act(async () => ref.current!.setText("   com espaços   "));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith("com espaços"));
  });

  it("esvaziar reporta prosa vazia", async () => {
    const { ref, onChange } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await act(async () => ref.current!.setText("texto"));
    onChange.mockClear();

    await act(async () => ref.current!.clear());

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(""));
  });
});

describe("SlashEditor — teclado", () => {
  it("Enter sem o menu aberto envia", async () => {
    const { onSubmit } = montar();
    await waitFor(() => expect(area()).toBeTruthy());

    fireEvent.keyDown(area(), { key: "Enter" });

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it("Shift+Enter quebra linha em vez de enviar", async () => {
    const { onSubmit } = montar();
    await waitFor(() => expect(area()).toBeTruthy());

    fireEvent.keyDown(area(), { key: "Enter", shiftKey: true });

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("outras teclas não enviam", async () => {
    const { onSubmit } = montar();
    await waitFor(() => expect(area()).toBeTruthy());

    fireEvent.keyDown(area(), { key: "a" });
    fireEvent.keyDown(area(), { key: "Escape" });

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("sem handler de envio, Enter não quebra", async () => {
    render(<SlashEditor commands={comandos} />);
    await waitFor(() => expect(area()).toBeTruthy());

    expect(() => fireEvent.keyDown(area(), { key: "Enter" })).not.toThrow();
  });
});

describe("SlashEditor — menu de comandos", () => {
  /** Abre o menu inserindo a barra por transação real do editor. */
  async function abrirMenu(ref: React.RefObject<SlashEditorHandle | null>, query = "") {
    await act(async () => ref.current!.setText(`/${query}`));
    await waitFor(() => expect(screen.getByRole("listbox")).toBeInTheDocument());
  }

  it("sem sugestão ativa, o menu não aparece", async () => {
    montar();
    await waitFor(() => expect(area()).toBeTruthy());

    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("a barra abre o menu com todos os comandos", async () => {
    const { ref } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());

    await abrirMenu(ref);

    expect(screen.getByText("Inovação")).toBeInTheDocument();
    expect(screen.getByText("Crise")).toBeInTheDocument();
  });

  it("digitar depois da barra filtra a lista", async () => {
    const { ref } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());

    await abrirMenu(ref, "ino");

    expect(screen.getByText("Inovação")).toBeInTheDocument();
    expect(screen.queryByText("Crise")).not.toBeInTheDocument();
  });

  it("consulta sem correspondência fecha o menu em vez de mostrar vazio", async () => {
    const { ref } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);

    await act(async () => ref.current!.setText("/xyzinexistente"));

    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
  });

  it("as setas movem a seleção em ciclo", async () => {
    const { ref } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);

    const itens = () => screen.getAllByRole("option");
    expect(itens()[0]).toHaveAttribute("aria-selected", "true");

    fireEvent.keyDown(area(), { key: "ArrowDown" });
    await waitFor(() => expect(itens()[1]).toHaveAttribute("aria-selected", "true"));

    // Com dois itens, descer de novo volta ao primeiro.
    fireEvent.keyDown(area(), { key: "ArrowDown" });
    await waitFor(() => expect(itens()[0]).toHaveAttribute("aria-selected", "true"));
  });

  it("seta para cima a partir do primeiro vai para o último", async () => {
    const { ref } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);

    fireEvent.keyDown(area(), { key: "ArrowUp" });

    await waitFor(() =>
      expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true"),
    );
  });

  it("Escape fecha o menu sem escolher", async () => {
    const { ref, onSelect } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);
    onSelect.mockClear();

    fireEvent.keyDown(area(), { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("listbox")).not.toBeInTheDocument());
    expect(onSelect).not.toHaveBeenCalled();
  });

  it("Enter com o menu aberto escolhe o squad em vez de enviar", async () => {
    const { ref, onSelect, onSubmit } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);

    fireEvent.keyDown(area(), { key: "Enter" });

    // O `handleKeyDown` do editor sai cedo quando o menu está aberto — é o
    // suggestion que trata a tecla.
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("squad-1"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("Tab também escolhe", async () => {
    const { ref, onSelect } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);

    fireEvent.keyDown(area(), { key: "Tab" });

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("squad-1"));
  });

  it("a seta escolhida é a que Enter confirma", async () => {
    const { ref, onSelect } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);

    fireEvent.keyDown(area(), { key: "ArrowDown" });
    fireEvent.keyDown(area(), { key: "Enter" });

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("squad-2"));
  });

  it("clicar num item do menu escolhe aquele squad", async () => {
    const { ref, onSelect } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);

    // ⚠️ O `SlashMenu` escuta `onMouseDown`, não `onClick`, e chama
    // `preventDefault`: a escolha precisa acontecer ANTES de o editor perder o
    // foco. Um `fireEvent.click` não dispara nada.
    fireEvent.mouseDown(screen.getAllByRole("option")[1]);

    await waitFor(() => expect(onSelect).toHaveBeenCalledWith("squad-2"));
  });

  it("passar o mouse move a seleção", async () => {
    const { ref } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);

    fireEvent.mouseEnter(screen.getAllByRole("option")[1]);

    await waitFor(() =>
      expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true"),
    );
  });

  it("teclas irrelevantes não fecham nem escolhem", async () => {
    const { ref, onSelect } = montar();
    await waitFor(() => expect(ref.current).toBeTruthy());
    await abrirMenu(ref);

    fireEvent.keyDown(area(), { key: "ArrowLeft" });

    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
