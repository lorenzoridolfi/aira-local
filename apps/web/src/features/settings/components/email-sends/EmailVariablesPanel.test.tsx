import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EmailVariablesPanel, type VarGroup } from "./EmailVariablesPanel";

const GRUPOS: VarGroup[] = [
  {
    label: "Cliente",
    vars: [
      { key: "tenant.name", description: "Nome do cliente" },
      { key: "tenant.plan", description: "Plano contratado" },
    ],
  },
  { vars: [{ key: "user.email", description: "E-mail do destinatário" }] },
];

let writeText: ReturnType<typeof vi.fn>;

beforeEach(() => {
  writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
});

describe("EmailVariablesPanel — renderização", () => {
  it("mostra cada variável no formato de interpolação", () => {
    render(<EmailVariablesPanel groups={GRUPOS} />);

    expect(screen.getByText("{{tenant.name}}")).toBeInTheDocument();
    expect(screen.getByText("{{tenant.plan}}")).toBeInTheDocument();
    expect(screen.getByText("{{user.email}}")).toBeInTheDocument();
  });

  it("mostra o rótulo do grupo quando existe", () => {
    render(<EmailVariablesPanel groups={GRUPOS} />);
    expect(screen.getByText("Cliente")).toBeInTheDocument();
  });

  it("grupo sem rótulo renderiza só os chips", () => {
    render(<EmailVariablesPanel groups={[{ vars: [{ key: "a", description: "A" }] }]} />);

    expect(screen.getByText("{{a}}")).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  it("lista vazia não quebra", () => {
    const { container } = render(<EmailVariablesPanel groups={[]} />);
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });
});

describe("EmailVariablesPanel — cópia", () => {
  it("copia a variável já entre chaves duplas", async () => {
    // ⚠️ `userEvent.setup()` INSTALA um stub próprio de `navigator.clipboard`,
    // sobrescrevendo o espião do `beforeEach`. Reinstalar depois do setup é o
    // que faz a asserção medir o componente, e não o userEvent.
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    render(<EmailVariablesPanel groups={GRUPOS} />);

    await user.click(screen.getByText("{{tenant.name}}"));

    expect(writeText).toHaveBeenCalledWith("{{tenant.name}}");
  });

  it("ausência de clipboard na plataforma não quebra o clique", async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    render(<EmailVariablesPanel groups={GRUPOS} />);

    await user.click(screen.getByText("{{tenant.name}}"));

    // Sem clipboard o feedback visual ainda acontece — só não copia.
    expect(screen.getByText("{{tenant.name}}")).toBeInTheDocument();
  });
});

describe("EmailVariablesPanel — feedback temporário", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  /**
   * ⚠️ Nada de `userEvent` aqui: `hover`/`click` dele travam sob
   * `vi.useFakeTimers()` e o teste morre por timeout com `STACK_TRACE_ERROR`.
   * `fireEvent.click` é síncrono.
   *
   * O observável escolhido é o ÍCONE, não o texto do tooltip: o Radix só monta
   * o conteúdo do tooltip quando ele abre, e abrir depende de um hover com
   * atraso — mais um timer para atravessar sem ganho de informação.
   */
  const iconeDe = (chave: string) =>
    screen.getByText(`{{${chave}}}`).querySelector("svg")?.getAttribute("class") ?? "";

  /**
   * ⚠️ `handleCopy` faz `await navigator.clipboard.writeText(...)` ANTES de
   * `setCopiedKey`, então o estado só muda no microtask seguinte. `fireEvent`
   * é síncrono: sem envolver o clique num `act` assíncrono, a leitura do ícone
   * acontece antes da atualização e o teste mede o estado antigo.
   */
  const clicar = async (chave: string) => {
    await act(async () => {
      fireEvent.click(screen.getByText(`{{${chave}}}`));
    });
  };

  it("o chip copiado troca de ícone e volta depois de 1,5s", async () => {
    render(<EmailVariablesPanel groups={GRUPOS} />);
    const inicial = iconeDe("tenant.name");

    await clicar("tenant.name");
    const copiado = iconeDe("tenant.name");
    expect(copiado).not.toBe(inicial);
    // O ícone de confirmação usa a cor de destaque; o de cópia, a atenuada.
    expect(copiado).toContain("text-accent-foreground");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    expect(iconeDe("tenant.name")).toBe(inicial);
  });

  it("copiar um chip não altera os demais", async () => {
    render(<EmailVariablesPanel groups={GRUPOS} />);
    const outroAntes = iconeDe("tenant.plan");

    await clicar("tenant.name");

    expect(iconeDe("tenant.plan")).toBe(outroAntes);
  });

  it("copiar de novo antes do prazo reinicia a contagem", async () => {
    render(<EmailVariablesPanel groups={GRUPOS} />);

    await clicar("tenant.name");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    await clicar("tenant.name");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });

    // Passaram 2.000 ms do primeiro clique: sem o cancelamento do timer
    // anterior, o estado já teria voltado.
    expect(iconeDe("tenant.name")).toContain("text-accent-foreground");
  });

  it("copiar outro chip transfere a marcação", async () => {
    render(<EmailVariablesPanel groups={GRUPOS} />);

    await clicar("tenant.name");
    await clicar("tenant.plan");

    expect(iconeDe("tenant.plan")).toContain("text-accent-foreground");
    expect(iconeDe("tenant.name")).not.toContain("text-accent-foreground");
  });
});
