import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TemplateStep } from "./TemplateStep";

const setReviewMock = vi.fn();
const toastErrorMock = vi.fn();
let reviewName = "";

vi.mock("@/providers/ReviewContext", () => ({
  useReview: () => ({
    review: { name: reviewName, template: undefined, tags: [] },
    setReview: setReviewMock,
  }),
}));

vi.mock("sonner", () => ({
  toast: { error: (...a: unknown[]) => toastErrorMock(...a) },
}));

function setName(name: string) {
  reviewName = name;
}

afterEach(() => {
  vi.clearAllMocks();
  reviewName = "";
});

/** Pega o botão de foco pelo label acessível, ignorando outros botões da página (ex: TagPicker). */
function getTemplateFocoButton() {
  return screen.getByRole("button", { name: "Percepção de marca" });
}

describe("TemplateStep — validação do nome antes de selecionar foco", () => {
  it("exibe toast, move foco para o input e não avança quando o nome está vazio", async () => {
    setName("");
    const onContinue = vi.fn();
    render(<TemplateStep onContinue={onContinue} />);

    await userEvent.click(getTemplateFocoButton());

    expect(toastErrorMock).toHaveBeenCalledOnce();
    expect(toastErrorMock).toHaveBeenCalledWith(
      "Informe o nome da pesquisa antes de escolher o foco.",
      { id: "quali-nome-obrigatorio" },
    );
    expect(document.activeElement).toBe(document.getElementById("project-name"));
    expect(setReviewMock).not.toHaveBeenCalled();
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("exibe toast e não avança quando o nome contém apenas espaços", async () => {
    setName("   ");
    const onContinue = vi.fn();
    render(<TemplateStep onContinue={onContinue} />);

    await userEvent.click(getTemplateFocoButton());

    expect(toastErrorMock).toHaveBeenCalledOnce();
    expect(setReviewMock).not.toHaveBeenCalled();
    expect(onContinue).not.toHaveBeenCalled();
  });

  it("seleciona foco e avança quando o nome está preenchido", async () => {
    setName("Minha pesquisa");
    const onContinue = vi.fn();
    render(<TemplateStep onContinue={onContinue} />);

    await userEvent.click(getTemplateFocoButton());

    expect(toastErrorMock).not.toHaveBeenCalled();
    expect(setReviewMock).toHaveBeenCalledOnce();
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("usa o nome digitado pelo usuário (sem substituir por prefill do template)", async () => {
    setName("Nome definido pelo usuário");
    const onContinue = vi.fn();
    render(<TemplateStep onContinue={onContinue} />);

    await userEvent.click(getTemplateFocoButton());

    const updatedReview = setReviewMock.mock.calls[0][0] as { name: string };
    expect(updatedReview.name).toBe("Nome definido pelo usuário");
  });
});
