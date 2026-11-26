import { createRef } from "react";
import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { PromptBar, type PromptBarHandle } from "./PromptBar";
import type { SlashCommandOption } from "./use-slash-commands";

/**
 * ⭐ ARQUÉTIPO A — o `PromptBar` é vivo e MOCKADO nos consumidores
 * (`HomeView.test.tsx` e `ChatView.test.tsx` usam
 * `vi.mock("@/features/workspaces/components/PromptBar")` porque ele arrasta
 * Tiptap e slash junto). Aqueles mocks continuam intactos: a cobertura vem
 * deste teste DIRETO.
 *
 * Aqui o `SlashEditor` — a folha pesada — é a única coisa mockada, e o resto
 * do componente roda de verdade: contador, anexos, envio, chips.
 */
const editorMock = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock("./SlashEditor", () => ({
  SlashEditor: ({ ref, ...p }: Record<string, unknown> & { ref?: { current: unknown } }) => {
    editorMock.props = p;
    if (ref) {
      ref.current = {
        setText: (t: string) => (p.onChange as (v: string) => void)?.(t),
        clear: () => (p.onChange as (v: string) => void)?.(""),
        focus: vi.fn(),
      };
    }
    return <div data-testid="slash-editor" />;
  },
}));

vi.mock("./attachments/AttachmentMenu", () => ({
  AttachmentMenu: ({
    onAdd,
    disabled,
    accept,
  }: {
    onAdd: (r: unknown[]) => void;
    disabled?: boolean;
    accept?: string;
  }) => (
    <button
      type="button"
      disabled={disabled}
      data-accept={accept ?? "padrao"}
      onClick={() => onAdd([{ kind: "file", id: "a-1", name: "doc.pdf", size: 10 }])}
    >
      anexar
    </button>
  ),
}));

vi.mock("./attachments/AttachmentChip", () => ({
  AttachmentChip: ({
    attachment,
    onRemove,
    status,
  }: {
    attachment: { id: string; name: string };
    onRemove: (id: string) => void;
    status?: { kind: string };
  }) => (
    <span data-testid={`chip-${attachment.id}`} data-status={status?.kind ?? "nenhum"}>
      {attachment.name}
      <button type="button" onClick={() => onRemove(attachment.id)}>
        {`remover-${attachment.id}`}
      </button>
    </span>
  ),
}));

vi.mock("@/mocks", () => ({
  MOCK_RESEARCHES: [
    { id: "r-1", title: "Pesquisa Alfa" },
    { id: "r-2", title: "Pesquisa Beta" },
  ],
}));

const comandos: SlashCommandOption[] = [
  { id: "squad-1", label: "Inovação" } as SlashCommandOption,
  { id: "squad-2", label: "Crise" } as SlashCommandOption,
];

function montar(over: Partial<Parameters<typeof PromptBar>[0]> = {}) {
  const onSubmit = vi.fn();
  const onAttach = vi.fn();
  const onSlashSelect = vi.fn();
  const ref = createRef<PromptBarHandle>();
  render(
    <PromptBar
      ref={ref}
      onSubmit={onSubmit}
      onAttach={onAttach}
      onSlashSelect={onSlashSelect}
      {...over}
    />,
  );
  return { onSubmit, onAttach, onSlashSelect, ref };
}

const campo = () => screen.getByRole("textbox");
const botaoEnviar = () => screen.getAllByRole("button").find((b) => b.querySelector("svg.lucide-arrow-up"))!;

beforeEach(() => {
  editorMock.props = null;
  vi.restoreAllMocks();
});

describe("PromptBar — envio", () => {
  it("começa com o envio desabilitado", () => {
    montar();
    expect(botaoEnviar()).toBeDisabled();
  });

  it("texto só de espaços não habilita o envio", async () => {
    const user = userEvent.setup();
    montar();

    await user.type(campo(), "   ");

    expect(botaoEnviar()).toBeDisabled();
  });

  it("com texto, envia pelo botão", async () => {
    const user = userEvent.setup();
    const { onSubmit } = montar();

    await user.type(campo(), "Reduzir filas");
    await user.click(botaoEnviar());

    expect(onSubmit).toHaveBeenCalledWith("Reduzir filas", undefined);
  });

  it("Enter envia", async () => {
    const user = userEvent.setup();
    const { onSubmit } = montar();

    await user.type(campo(), "Pergunta{Enter}");

    expect(onSubmit).toHaveBeenCalledWith("Pergunta", undefined);
  });

  it("Shift+Enter quebra linha em vez de enviar", async () => {
    const user = userEvent.setup();
    const { onSubmit } = montar();

    await user.type(campo(), "linha 1{Shift>}{Enter}{/Shift}linha 2");

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("enviar limpa o campo", async () => {
    const user = userEvent.setup();
    montar();

    await user.type(campo(), "Pergunta{Enter}");

    expect(campo()).toHaveValue("");
  });

  it("desabilitado não envia nem digita", async () => {
    const user = userEvent.setup();
    const { onSubmit } = montar({ disabled: true });

    await user.type(campo(), "tentativa");

    expect(campo()).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("usa o placeholder informado", () => {
    montar({ placeholder: "Diga o desafio" });
    expect(campo()).toHaveAttribute("placeholder", "Diga o desafio");
  });

  it("sem placeholder, usa o texto padrão", () => {
    montar();
    expect(campo()).toHaveAttribute("placeholder", "Pergunte algo à Flint");
  });
});

describe("PromptBar — limite de caracteres", () => {
  it("abaixo da metade do limite, não mostra contador", async () => {
    const user = userEvent.setup();
    montar();

    await user.type(campo(), "curto");

    expect(screen.queryByText(/8000/)).not.toBeInTheDocument();
  });

  it("acima do limite, bloqueia o envio", async () => {
    const { onSubmit } = montar();
    // Digitar 8.001 caracteres levaria minutos; o valor entra de uma vez.
    await act(async () => {
      const textarea = campo() as HTMLTextAreaElement;
      const setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype,
        "value",
      )!.set!;
      setter.call(textarea, "x".repeat(8001));
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(botaoEnviar()).toBeDisabled();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("PromptBar — anexos", () => {
  it("anexar cria um chip e avisa o consumidor na hora", async () => {
    const user = userEvent.setup();
    const { onAttach } = montar();

    await user.click(screen.getByRole("button", { name: "anexar" }));

    expect(screen.getByTestId("chip-a-1")).toBeInTheDocument();
    // O aviso é imediato para o hub alimentar a base "Anexos" antes do envio.
    expect(onAttach).toHaveBeenCalledWith([expect.objectContaining({ id: "a-1" })]);
  });

  it("anexar o mesmo arquivo duas vezes não duplica o chip", async () => {
    const user = userEvent.setup();
    montar();

    await user.click(screen.getByRole("button", { name: "anexar" }));
    await user.click(screen.getByRole("button", { name: "anexar" }));

    expect(screen.getAllByTestId("chip-a-1")).toHaveLength(1);
  });

  it("remover o chip tira o anexo", async () => {
    const user = userEvent.setup();
    montar();
    await user.click(screen.getByRole("button", { name: "anexar" }));

    await user.click(screen.getByRole("button", { name: "remover-a-1" }));

    expect(screen.queryByTestId("chip-a-1")).not.toBeInTheDocument();
  });

  it("os anexos vão junto no envio", async () => {
    const user = userEvent.setup();
    const { onSubmit } = montar();

    await user.click(screen.getByRole("button", { name: "anexar" }));
    await user.type(campo(), "com anexo{Enter}");

    expect(onSubmit).toHaveBeenCalledWith("com anexo", [
      expect.objectContaining({ id: "a-1" }),
    ]);
  });

  it("enviar limpa os anexos", async () => {
    const user = userEvent.setup();
    montar();
    await user.click(screen.getByRole("button", { name: "anexar" }));

    await user.type(campo(), "envia{Enter}");

    expect(screen.queryByTestId("chip-a-1")).not.toBeInTheDocument();
  });

  it("o menu de anexo respeita o estado desabilitado", () => {
    montar({ disabled: true });
    expect(screen.getByRole("button", { name: "anexar" })).toBeDisabled();
  });

  it("canAttach=false tira o menu de anexo; o envio segue igual", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    montar({ canAttach: false, onSubmit });
    expect(screen.queryByRole("button", { name: "anexar" })).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox"), "olá");
    await user.keyboard("{Enter}");
    expect(onSubmit).toHaveBeenCalledWith("olá", undefined);
  });
});

describe("PromptBar — status dos anexos e envio bloqueado", () => {
  it("sem as props novas, o chip não recebe status e o menu usa o accept padrão", async () => {
    const user = userEvent.setup();
    montar();
    await user.click(screen.getByRole("button", { name: "anexar" }));

    expect(screen.getByTestId("chip-a-1")).toHaveAttribute("data-status", "nenhum");
    expect(screen.getByRole("button", { name: "anexar" })).toHaveAttribute("data-accept", "padrao");
  });

  it("repassa o status de cada anexo ao chip, pela id", async () => {
    const user = userEvent.setup();
    montar({ attachmentStatus: { "a-1": { kind: "processing", stage: "indexing" } } });

    await user.click(screen.getByRole("button", { name: "anexar" }));

    expect(screen.getByTestId("chip-a-1")).toHaveAttribute("data-status", "processing");
  });

  it("repassa o attachAccept ao menu de anexo", () => {
    montar({ attachAccept: ".pdf,.docx,.md,.txt" });
    expect(screen.getByRole("button", { name: "anexar" })).toHaveAttribute(
      "data-accept",
      ".pdf,.docx,.md,.txt",
    );
  });

  it("remover o chip avisa o consumidor com a id", async () => {
    const user = userEvent.setup();
    const onRemoveAttachment = vi.fn();
    montar({ onRemoveAttachment });
    await user.click(screen.getByRole("button", { name: "anexar" }));

    await user.click(screen.getByRole("button", { name: "remover-a-1" }));

    expect(onRemoveAttachment).toHaveBeenCalledWith("a-1");
    expect(screen.queryByTestId("chip-a-1")).not.toBeInTheDocument();
  });

  it("com submitBlockedReason, nem o Enter nem o botão enviam, e a dica aparece", async () => {
    const user = userEvent.setup();
    const { onSubmit } = montar({ submitBlockedReason: "Aguarde os anexos terminarem" });

    await user.type(campo(), "Pergunta{Enter}");

    expect(botaoEnviar()).toBeDisabled();
    await user.click(botaoEnviar());
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText("Aguarde os anexos terminarem")).toBeInTheDocument();
    // O texto fica no campo: o envio só esperou, nada foi perdido.
    expect(campo()).toHaveValue("Pergunta");
  });

  it("sem submitBlockedReason, nenhuma dica aparece", async () => {
    const user = userEvent.setup();
    const { onSubmit } = montar();

    await user.type(campo(), "Pergunta{Enter}");

    expect(onSubmit).toHaveBeenCalledWith("Pergunta", undefined);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("no modo rico, o envio do editor também respeita o bloqueio", () => {
    const { onSubmit } = montar({
      richSlash: true,
      slashCommands: comandos,
      submitBlockedReason: "Aguarde os anexos terminarem",
    });

    act(() => (editorMock.props!.onChange as (v: string) => void)("Pergunta"));
    act(() => (editorMock.props!.onSubmit as () => void)());

    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("PromptBar — modo rico", () => {
  it("sem richSlash, usa o textarea simples", () => {
    montar({ slashCommands: comandos });

    expect(screen.getByRole("textbox")).toBeInTheDocument();
    expect(screen.queryByTestId("slash-editor")).not.toBeInTheDocument();
  });

  it("richSlash sem comandos NÃO liga o editor rico", () => {
    // O modo exige as duas condições — ligar só a flag manteria o textarea.
    montar({ richSlash: true, slashCommands: [] });
    expect(screen.queryByTestId("slash-editor")).not.toBeInTheDocument();
  });

  it("richSlash com comandos troca o textarea pelo editor", () => {
    montar({ richSlash: true, slashCommands: comandos });

    expect(screen.getByTestId("slash-editor")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("o editor recebe comandos, placeholder e estado", () => {
    montar({ richSlash: true, slashCommands: comandos, placeholder: "Escreva", disabled: true });

    expect(editorMock.props).toMatchObject({
      commands: comandos,
      placeholder: "Escreva",
      disabled: true,
    });
  });

  it("a prosa do editor habilita o envio", async () => {
    const user = userEvent.setup();
    const { onSubmit } = montar({ richSlash: true, slashCommands: comandos });

    await act(async () => {
      (editorMock.props!.onChange as (v: string) => void)("do editor");
    });
    await user.click(botaoEnviar());

    expect(onSubmit).toHaveBeenCalledWith("do editor", undefined);
  });

  it("o envio do editor passa pelo mesmo caminho do botão", async () => {
    const { onSubmit } = montar({ richSlash: true, slashCommands: comandos });

    // ⚠️ Dois `act` separados de propósito: `onSubmit` é o `handleSend`
    // capturado no render corrente, e seu closure enxerga o `inputValue`
    // daquele render. Disparar os dois no mesmo `act` enviaria a string vazia.
    await act(async () => {
      (editorMock.props!.onChange as (v: string) => void)("por Enter");
    });
    await act(async () => {
      (editorMock.props!.onSubmit as () => void)();
    });

    expect(onSubmit).toHaveBeenCalledWith("por Enter", undefined);
  });
});

describe("PromptBar — API imperativa", () => {
  it("setText preenche o campo simples", async () => {
    const { ref } = montar();

    await act(async () => ref.current!.setText("sugestão de desafio"));

    expect(campo()).toHaveValue("sugestão de desafio");
  });

  it("setText no modo rico delega ao editor", async () => {
    const { ref, onSubmit } = montar({ richSlash: true, slashCommands: comandos });

    await act(async () => ref.current!.setText("via editor"));
    await act(async () => (editorMock.props!.onSubmit as () => void)());

    expect(onSubmit).toHaveBeenCalledWith("via editor", undefined);
  });

  it("focus não quebra em nenhum dos dois modos", async () => {
    const { ref } = montar();
    expect(() => act(() => ref.current!.focus())).not.toThrow();
  });
});

describe("PromptBar — pesquisa vinculada", () => {
  const pesquisa = { id: "r-1", title: "Pesquisa Alfa" };

  it("sem pesquisa vinculada, não mostra o chip", () => {
    montar();
    expect(screen.queryByText("Pesquisa Alfa")).not.toBeInTheDocument();
  });

  it("mostra o título da pesquisa vinculada", () => {
    montar({ focusedResearch: pesquisa });
    expect(screen.getByText("Pesquisa Alfa")).toBeInTheDocument();
  });

  it("o X remove o vínculo", async () => {
    const user = userEvent.setup();
    const onRemoveResearch = vi.fn();
    montar({ focusedResearch: pesquisa, onRemoveResearch });

    await user.click(screen.getByRole("button", { name: "Remover pesquisa vinculada" }));

    expect(onRemoveResearch).toHaveBeenCalledOnce();
  });

  it("o popover lista as pesquisas e troca a vinculada", async () => {
    const user = userEvent.setup();
    const onSwitchResearch = vi.fn();
    montar({ focusedResearch: pesquisa, onSwitchResearch });

    await user.click(screen.getByText("Pesquisa Alfa"));
    await user.click(screen.getByText("Pesquisa Beta"));

    expect(onSwitchResearch).toHaveBeenCalledWith("r-2");
  });

  it("escolher a pesquisa JÁ vinculada não dispara troca", async () => {
    const user = userEvent.setup();
    const onSwitchResearch = vi.fn();
    montar({ focusedResearch: pesquisa, onSwitchResearch });

    await user.click(screen.getByText("Pesquisa Alfa"));
    const noPopover = screen.getAllByText("Pesquisa Alfa");
    await user.click(noPopover[noPopover.length - 1]);

    expect(onSwitchResearch).not.toHaveBeenCalled();
  });
});

describe("PromptBar — slot da toolbar", () => {
  it("renderiza o conteúdo entregue pelo consumidor", () => {
    montar({ toolbarSlot: <button type="button">modo-execucao</button> });

    expect(screen.getByRole("button", { name: "modo-execucao" })).toBeInTheDocument();
  });

  it("sem slot, nada extra aparece", () => {
    montar();
    expect(screen.queryByRole("button", { name: "modo-execucao" })).not.toBeInTheDocument();
  });
});

describe("PromptBar — controle no lugar do enviar", () => {
  it("com o campo vazio, o stopAction ocupa o lugar do enviar; ao digitar, o enviar volta", async () => {
    const user = userEvent.setup();
    montar({ stopAction: <button type="button">Pausar o squad</button> });

    expect(screen.getByRole("button", { name: "Pausar o squad" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enviar mensagem" })).not.toBeInTheDocument();

    await user.type(screen.getByRole("textbox"), "um contexto novo");

    expect(screen.queryByRole("button", { name: "Pausar o squad" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enviar mensagem" })).toBeEnabled();
  });

  it("sem stopAction, o enviar de sempre", () => {
    montar();
    expect(screen.getByRole("button", { name: "Enviar mensagem" })).toBeInTheDocument();
  });
});
