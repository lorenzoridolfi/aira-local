import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";

/* ─────────────────────────────────────────────────────────────────────────────
   Teste UNITÁRIO do SquadSessionCard: só a lógica do card roda de verdade
   (qual ação vai no header, rótulo de status, `formatWhen`, stopPropagation,
   guarda do modo edição). Todo colaborador é dublê:

   - EntityCard, @aira/ui e lucide viram primitivos HTML — o teste não depende do
     markup nem do comportamento do design system;
   - `displaySquadName` vira spy — a regra de nome de exibição tem teste próprio;
   - o resto do que `SquadSessionsActivity` importa (providers, squad-engine, env,
     router, sonner…) é usado só pela LISTA, não pelo card. Mockado com factory,
     o módulo real nem é carregado.
   ───────────────────────────────────────────────────────────────────────────── */

const { displaySquadName } = vi.hoisted(() => ({
  displaySquadName: vi.fn((nome: string | undefined) => `squad:${nome}`),
}));

vi.mock("../lib/engine-squads", () => ({ displaySquadName }));

/* Stub "falante" do EntityCard: cada slot sai num wrapper com `data-slot`, para o
   teste saber EM QUE slot o card pôs cada coisa. O onClick fica no contêiner,
   como no real — é por ele que o clique no card chega ao `onOpen`. */
vi.mock("@/components/shared/EntityCard", () => ({
  EntityCard: ({
    onClick,
    actions,
    title,
    footer,
  }: {
    onClick?: React.MouseEventHandler<HTMLDivElement>;
    actions?: React.ReactNode;
    title?: React.ReactNode;
    footer?: React.ReactNode;
  }) => (
    <div data-testid="entity-card" onClick={onClick}>
      <div data-slot="actions">{actions}</div>
      <div data-slot="title">{title}</div>
      <div data-slot="footer">{footer}</div>
    </div>
  ),
}));

vi.mock("@aira/ui/components/button", () => ({
  Button: ({
    variant: _variant,
    size: _size,
    asChild: _asChild,
    ...rest
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: string;
    size?: string;
    asChild?: boolean;
  }) => <button type="button" {...rest} />,
}));

vi.mock("@aira/ui/components/badge", () => ({
  Badge: ({ children }: { children?: React.ReactNode }) => (
    <span data-testid="squad-badge">{children}</span>
  ),
}));

vi.mock("@aira/ui/components/card", () => ({
  Card: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
  CardTitle: ({ children }: { children?: React.ReactNode }) => <h3>{children}</h3>,
}));

vi.mock("@aira/ui/components/input", () => ({
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
}));

/* O DropdownMenu do Radix não abre em jsdom por clique sintético (mesma decisão
   de LibraryView.test.tsx e AppSidebarMVP.test.tsx): o pass-through mantém os
   itens no DOM. Sem isto, "o item não aparece" passaria pelo motivo errado —
   nenhum item aparece, com ou sem a env. */
vi.mock("@aira/ui/components/dropdown-menu", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    DropdownMenu: Pass,
    DropdownMenuContent: Pass,
    DropdownMenuSeparator: () => <hr />,
    DropdownMenuItem: ({
      children,
      onClick,
      disabled,
    }: {
      children?: React.ReactNode;
      onClick?: (e: React.MouseEvent) => void;
      disabled?: boolean;
    }) => (
      <button type="button" onClick={onClick} disabled={disabled}>
        {children}
      </button>
    ),
    DropdownMenuTrigger: Pass,
  };
});

vi.mock("lucide-react", () => {
  const icon = (nome: string) => () => <svg data-icon={nome} />;
  return {
    Check: icon("Check"),
    Clock: icon("Clock"),
    Loader2: icon("Loader2"),
    MessageCircleQuestion: icon("MessageCircleQuestion"),
    MessageSquareDashed: icon("MessageSquareDashed"),
    MoreVertical: icon("MoreVertical"),
    Pause: icon("Pause"),
    FileDown: icon("FileDown"),
    FileText: icon("FileText"),
    Lock: icon("Lock"),
    Pencil: icon("Pencil"),
    RefreshCw: icon("RefreshCw"),
    RotateCcw: icon("RotateCcw"),
    Search: icon("Search"),
    Trash2: icon("Trash2"),
    WifiOff: icon("WifiOff"),
    X: icon("X"),
  };
});

/* ── Dependências só da LISTA (SquadSessionsActivity): o card não toca nelas. ── */
vi.mock("react-router", () => ({ useNavigate: vi.fn() }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@aira/ui/components/select", () => ({
  Select: () => null,
  SelectContent: () => null,
  SelectItem: () => null,
  SelectTrigger: () => null,
  SelectValue: () => null,
}));
vi.mock("@/components/shared/SelectCustomerState", () => ({ SelectCustomerState: () => null }));
vi.mock("@/lib/ui/glossary", () => ({ GLOSSARY: {} }));
vi.mock("@/lib/env", () => ({ AUDIT_EXPORT: false }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: vi.fn(), useIsMjvAdmin: vi.fn() }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: vi.fn(), useTenantScope: vi.fn() }));
vi.mock("../lib/squad-engine", () => ({
  cancelSquadSession: vi.fn(),
  deleteSquadSession: vi.fn(),
  getSessionLlmReport: vi.fn(),
  getSessionLog: vi.fn(),
  problemDetail: vi.fn(),
  rerunSquadSession: vi.fn(),
  listSquadSessions: vi.fn(),
  renameSquadSession: vi.fn(),
}));
vi.mock("../lib/session-route", () => ({
  initialSessionTab: vi.fn(),
  sessionTabPath: vi.fn(),
}));

import { SquadSessionCard, travaDeOutraPessoa } from "./SquadSessionsActivity";
import { lerFila } from "../lib/fila-do-cliente";
import type { SquadSessionSummary } from "../lib/squad-engine";

const SESSION: SquadSessionSummary = {
  id: "sess-1",
  squad: "Inovação",
  recipe: "ideation-workshop",
  challenge: "Como aumentar a retenção de clientes?",
  status: "done",
  created: "2026-06-25T12:00:00Z",
};

/** Props mínimas com todos os handlers como spies; o teste sobrescreve o que precisa. */
function makeProps(overrides: Partial<React.ComponentProps<typeof SquadSessionCard>> = {}) {
  return {
    session: SESSION,
    onOpen: vi.fn(),
    onStartEdit: vi.fn(),
    onRerun: vi.fn(),
    onRemove: vi.fn(),
    onCancel: vi.fn(),
    canRerun: false,
    isCancelling: false,
    isEditing: false,
    editValue: "",
    onEditChange: vi.fn(),
    onSaveEdit: vi.fn(),
    onCancelEdit: vi.fn(),
    ...overrides,
  } satisfies React.ComponentProps<typeof SquadSessionCard>;
}

const slot = (nome: string) =>
  screen.getByTestId("entity-card").querySelector(`[data-slot="${nome}"]`) as HTMLElement;

beforeEach(() => {
  displaySquadName.mockClear();
});

describe("SquadSessionCard", () => {
  it("renderiza o título (challenge) no slot de título", () => {
    render(<SquadSessionCard {...makeProps()} />);
    expect(slot("title")).toHaveTextContent("Como aumentar a retenção de clientes?");
  });

  it("o badge mostra o nome de EXIBIÇÃO da squad, não o valor cru", () => {
    render(<SquadSessionCard {...makeProps()} />);
    expect(displaySquadName).toHaveBeenCalledWith("Inovação");
    expect(screen.getByTestId("squad-badge")).toHaveTextContent("squad:Inovação");
  });

  it("tem o botão de mais ações (⋮) no slot de ações", () => {
    render(<SquadSessionCard {...makeProps()} />);
    expect(slot("actions")).toContainElement(screen.getByLabelText("Mais ações"));
  });

  it("chama onOpen ao clicar no card", () => {
    const onOpen = vi.fn();
    render(<SquadSessionCard {...makeProps({ onOpen })} />);
    fireEvent.click(screen.getByText("Como aumentar a retenção de clientes?"));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  /* A receita saiu do card de propósito em 7fde94eb ("hide recipe name"): o
     `<p>` está comentado no componente. */
  it("não mostra a receita como subtítulo", () => {
    render(<SquadSessionCard {...makeProps()} />);
    expect(screen.queryByText("Ideation workshop")).not.toBeInTheDocument();
    expect(screen.queryByText("ideation-workshop")).not.toBeInTheDocument();
  });

  it("mostra a data de criação em formato absoluto quando é antiga", () => {
    render(<SquadSessionCard {...makeProps()} />);
    // A partir de 7 dias o formato volta a ser a data: dd/mm/aa (pt-BR).
    expect(screen.getByText(/\d{2}\/\d{2}\/\d{2}/)).toBeInTheDocument();
  });

  it("no modo edição mostra o Input e não chama onOpen ao clicar no card", () => {
    const onOpen = vi.fn();
    render(
      <SquadSessionCard
        {...makeProps({ onOpen, isEditing: true, editValue: SESSION.challenge })}
      />,
    );
    // Input de edição visível com o valor corrente.
    expect(screen.getByDisplayValue(SESSION.challenge)).toBeInTheDocument();
    // O ⋮ some no modo edição.
    expect(screen.queryByLabelText("Mais ações")).not.toBeInTheDocument();
    // Clicar no card (via badge da squad, fora do input) não navega.
    fireEvent.click(screen.getByTestId("squad-badge"));
    expect(onOpen).not.toHaveBeenCalled();
  });
});

/* ─────────────────────────────────────────────────────────────────────────────
   Acabamento portado do aira-demo-febraban (spec `biblioteca-ui-do-febraban`).
   ───────────────────────────────────────────────────────────────────────────── */

describe("SquadSessionCard — data em linguagem natural (R-07)", () => {
  /* Relógio fixo: sem ele "hoje"/"ontem" dependeriam da hora em que a suíte
     roda, e o teste passaria a falhar sozinho perto da meia-noite. */
  const AGORA = new Date("2026-08-12T15:00:00Z");

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(AGORA);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const renderCriadaEm = (created: string) =>
    render(<SquadSessionCard {...makeProps({ session: { ...SESSION, created } })} />);

  it("hoje vira 'hoje às HH:MM'", () => {
    renderCriadaEm("2026-08-12T09:30:00Z");
    expect(screen.getByText(/^hoje às \d{2}:\d{2}$/)).toBeInTheDocument();
  });

  it("ontem vira 'ontem às HH:MM'", () => {
    renderCriadaEm("2026-08-11T09:30:00Z");
    expect(screen.getByText(/^ontem às \d{2}:\d{2}$/)).toBeInTheDocument();
  });

  it("dentro da semana vira 'há N dias'", () => {
    renderCriadaEm("2026-08-09T09:30:00Z");
    expect(screen.getByText("há 3 dias")).toBeInTheDocument();
  });

  it("a partir de 7 dias volta à data curta", () => {
    renderCriadaEm("2026-07-01T09:30:00Z");
    expect(screen.getByText("01/07/26")).toBeInTheDocument();
  });

  /* A sessão das 23h de ONTEM, vista às 15h de hoje, tem 16h de idade — menos
     de um dia — e ainda assim é "ontem". A fronteira é a meia-noite local, não
     uma janela de 24h; trocar por `diff < 86400000` quebra este caso.
     A data é montada por componentes LOCAIS de propósito: um literal ISO com Z
     mudaria de dia conforme o fuso em que a suíte roda. */
  it("a fronteira é o dia de calendário, não uma janela de 24h", () => {
    const ontemTardeLocal = new Date(AGORA);
    ontemTardeLocal.setDate(ontemTardeLocal.getDate() - 1);
    ontemTardeLocal.setHours(23, 0, 0, 0);

    renderCriadaEm(ontemTardeLocal.toISOString());
    expect(screen.getByText(/^ontem às 23:00$/)).toBeInTheDocument();
  });

  it("data ilegível devolve o valor original, sem 'Invalid Date'", () => {
    renderCriadaEm("nao-e-uma-data");
    expect(screen.getByText("nao-e-uma-data")).toBeInTheDocument();
  });
});

describe("SquadSessionCard — status em sentence case (R-08)", () => {
  const comStatus = (status: SquadSessionSummary["status"]) =>
    render(<SquadSessionCard {...makeProps({ session: { ...SESSION, status } })} />);

  it("erro", () => {
    comStatus("error");
    expect(slot("footer")).toHaveTextContent("Erro na execução");
  });

  it("encerrada (a antiga interrompida, CAN-03)", () => {
    comStatus("interrupted");
    expect(slot("footer")).toHaveTextContent("Encerrada");
  });

  it("pausada: distinta de em andamento, encerrada e aguardando, sem dizer quem (PAU-16)", () => {
    comStatus("paused");
    expect(slot("footer")).toHaveTextContent("Pausada");
    expect(slot("footer")).not.toHaveTextContent("você");
    expect(slot("footer")).not.toHaveTextContent("Em andamento");
  });

  it("em andamento", () => {
    comStatus("running");
    expect(slot("footer")).toHaveTextContent("Em andamento");
  });

  it("no gate: em andamento, aguardando resposta (B7)", () => {
    comStatus("awaiting");
    expect(slot("footer")).toHaveTextContent("Em andamento · aguardando resposta");
  });

  it("concluída não renderiza rótulo de status", () => {
    comStatus("done");
    for (const rotulo of ["Erro na execução", "Encerrada", "Em andamento"]) {
      expect(screen.queryByText(rotulo)).not.toBeInTheDocument();
    }
  });
});

/* Item 7: o selo diz o motivo da espera. A fila vem da lista inteira do cliente; os campos
   opcionais (`created_by_name`, `holds_slot`, `paused_at`) só refinam o texto. */
describe("SquadSessionCard — selo com o motivo (B8 a B16)", () => {
  const sessao = (over: Partial<SquadSessionSummary>): SquadSessionSummary => ({ ...SESSION, ...over });
  const selo = (s: SquadSessionSummary, lista: SquadSessionSummary[]) => {
    render(<SquadSessionCard {...makeProps({ session: s, fila: lerFila(lista) })} />);
    return slot("footer");
  };

  it("na fila atrás de uma sessão rodando, SEM o nome de quem criou (B12)", () => {
    const naFila = sessao({ id: "q", status: "queued", queue_position: 1 });
    expect(selo(naFila, [sessao({ id: "r", status: "running" }), naFila])).toHaveTextContent(
      "Na fila · espera a sessão em andamento",
    );
  });

  it("na fila atrás de uma sessão rodando, COM o nome de quem criou (B11)", () => {
    const naFila = sessao({ id: "q", status: "queued", queue_position: 1 });
    const rodando = sessao({ id: "r", status: "running", created_by_name: "Ana Souza" });
    expect(selo(naFila, [rodando, naFila])).toHaveTextContent("Na fila · atrás da sessão de Ana");
  });

  it("na fila atrás de uma sessão no gate (B13) e de uma pausada (B14)", () => {
    const naFila = sessao({ id: "q", status: "queued", queue_position: 1 });
    expect(selo(naFila, [sessao({ id: "g", status: "awaiting" }), naFila])).toHaveTextContent(
      "Na fila · espera uma validação",
    );
    cleanup();
    expect(selo(naFila, [sessao({ id: "p", status: "paused" }), naFila])).toHaveTextContent(
      "Na fila · espera uma sessão pausada",
    );
  });

  it("na fila com mais de uma à frente diz quantas (B15); sem a posição, só Na fila (B16)", () => {
    expect(selo(sessao({ status: "queued", queue_position: 3 }), [])).toHaveTextContent("Na fila · 3 à frente");
    cleanup();
    const s = selo(sessao({ status: "queued" }), []);
    expect(s).toHaveTextContent("Na fila");
    expect(s).not.toHaveTextContent("à frente");
  });

  it("pausada com o horário diz há quanto tempo (B9); sem ele, só Pausada (B8)", () => {
    const ha12min = new Date(Date.now() - 12 * 60_000 - 5_000).toISOString();
    const comHorario = sessao({ status: "paused", paused_at: ha12min });
    expect(selo(comHorario, [comHorario])).toHaveTextContent("Pausada há 12 min");
    cleanup();
    const semHorario = sessao({ status: "paused" });
    const s = selo(semHorario, [semHorario]);
    expect(s).toHaveTextContent("Pausada");
    expect(s).not.toHaveTextContent("há");
  });

  it("pausada que perdeu a vez: o motor diz (holds_slot false) ou a lista mostra outra em andamento (B10)", () => {
    const pelaFlag = sessao({ id: "p", status: "paused", holds_slot: false });
    expect(selo(pelaFlag, [pelaFlag])).toHaveTextContent("Pausada · volta pela fila");
    cleanup();
    const semCampo = sessao({ id: "p", status: "paused" });
    expect(selo(semCampo, [semCampo, sessao({ id: "r", status: "running" })])).toHaveTextContent(
      "Pausada · volta pela fila",
    );
  });
});

/* Item 6: encerrar e sair da fila moram no menu ⋯, como o Excluir. Não há mais o X solto
   no card: o gesto sem volta é sempre um item de menu, e a confirmação é do pai. */
describe("SquadSessionCard — encerrar a sessão parada, sair da fila (M1 a M4)", () => {
  const comStatus = (status: SquadSessionSummary["status"], over = {}) =>
    render(<SquadSessionCard {...makeProps({ session: { ...SESSION, status }, ...over })} />);

  /** Os itens do menu, na ordem em que aparecem, com o separador marcado. */
  const itensDoMenu = () =>
    Array.from(slot("actions").querySelectorAll("button, hr"))
      .filter((el) => el.getAttribute("aria-label") !== "Mais ações")
      .map((el) => (el.tagName === "HR" ? "separador" : el.textContent));

  it("pausada, o ⋯ tem Editar nome, o separador e Encerrar sessão, nessa ordem", () => {
    comStatus("paused");
    expect(slot("actions")).toContainElement(screen.getByLabelText("Mais ações"));
    expect(itensDoMenu()).toEqual(["Editar nome", "separador", "Encerrar sessão"]);
  });

  it("no gate, o ⋯ tem Editar nome e Encerrar sessão", () => {
    comStatus("awaiting");
    expect(screen.getByLabelText("Mais ações")).toBeInTheDocument();
    expect(itensDoMenu()).toEqual(["Editar nome", "separador", "Encerrar sessão"]);
  });

  it("na fila, o ⋯ tem Editar nome e Sair da fila", () => {
    comStatus("queued");
    expect(screen.getByLabelText("Mais ações")).toBeInTheDocument();
    expect(itensDoMenu()).toEqual(["Editar nome", "separador", "Sair da fila"]);
  });

  it("o Editar nome da sessão parada entra em edição sem abrir nem encerrar a sessão", () => {
    const onStartEdit = vi.fn();
    const onCancel = vi.fn();
    const onOpen = vi.fn();
    comStatus("paused", { onStartEdit, onCancel, onOpen });
    fireEvent.click(screen.getByRole("button", { name: "Editar nome" }));
    expect(onStartEdit).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("parada e com a trava de outra pessoa, o card não tem menu: nem Editar nome", () => {
    comStatus("paused", { lockedBy: "Ana" });
    expect(screen.queryByLabelText("Mais ações")).not.toBeInTheDocument();
    expect(screen.queryByText("Editar nome")).not.toBeInTheDocument();
  });

  it("rodando, não há ação no card: encerrar só depois de pausar", () => {
    comStatus("running");
    expect(screen.queryByRole("button", { name: "Encerrar sessão" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Mais ações")).not.toBeInTheDocument();
  });

  it("concluída, o menu é o de sempre, com Excluir e sem encerrar", () => {
    comStatus("done");
    expect(screen.getByLabelText("Mais ações")).toBeInTheDocument();
    expect(screen.getByText("Excluir sessão")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Encerrar sessão" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sair da fila" })).not.toBeInTheDocument();
  });

  it("o clique chama onCancel sem abrir a sessão", () => {
    const onCancel = vi.fn();
    const onOpen = vi.fn();
    comStatus("paused", { onCancel, onOpen });
    fireEvent.click(screen.getByRole("button", { name: "Encerrar sessão" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    // `stopPropagation`: o card inteiro é clicável e abriria o canvas junto.
    expect(onOpen).not.toHaveBeenCalled();
  });

  /* Enquanto o motor não confirmou a parada o item trava: sem isto, cada clique
     repetido dispara outro POST + outro reload da lista. */
  it("com o encerramento em voo, o item fica desabilitado", () => {
    const onCancel = vi.fn();
    comStatus("paused", { isCancelling: true, onCancel });
    const item = screen.getByRole("button", { name: "Encerrar sessão" });
    expect(item).toBeDisabled();
    fireEvent.click(item);
    expect(onCancel).not.toHaveBeenCalled();
  });

  it("o selo vira 'Encerrando…' ou 'Saindo da fila…' enquanto espera o motor (B17)", () => {
    comStatus("paused", { isCancelling: true });
    expect(screen.getByText("Encerrando…")).toBeInTheDocument();
    expect(screen.queryByText("Pausada")).not.toBeInTheDocument();
    cleanup();
    comStatus("queued", { isCancelling: true });
    expect(screen.getByText("Saindo da fila…")).toBeInTheDocument();
  });
});

/* Um usuário por vez (29/10): com outra pessoa na sessão, o card diz quem é, não abre e
   não oferece ação nenhuma. Quem decide se é outra pessoa é o pai (`travaDeOutraPessoa`). */
describe("SquadSessionCard — em edição por outra pessoa", () => {
  it("diz quem está na sessão, não abre e esconde as ações", () => {
    const onOpen = vi.fn();
    render(<SquadSessionCard {...makeProps({ onOpen, lockedBy: "Ana" })} />);
    expect(screen.getByText("Em edição por Ana")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Como aumentar a retenção de clientes?"));
    expect(onOpen).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("Mais ações")).toBeNull();
  });

  it("sem trava, o card abre e tem o ⋮", () => {
    const onOpen = vi.fn();
    render(<SquadSessionCard {...makeProps({ onOpen, lockedBy: null })} />);
    fireEvent.click(screen.getByText("Como aumentar a retenção de clientes?"));
    expect(onOpen).toHaveBeenCalled();
    expect(screen.getByLabelText("Mais ações")).toBeInTheDocument();
  });
});

describe("travaDeOutraPessoa", () => {
  const trava = (owner_sub: string, owner_name: string) => ({
    lock: { owner_sub, owner_name, until: "2026-10-29T10:01:30" },
  });

  it("a trava de outra pessoa é o nome dela", () => {
    expect(travaDeOutraPessoa(trava("sub-da-ana", "Ana"), "sub-do-bruno")).toBe("Ana");
  });

  it("a própria trava (segunda aba) não bloqueia", () => {
    expect(travaDeOutraPessoa(trava("sub-da-ana", "Ana"), "sub-da-ana")).toBeNull();
  });

  it("sem trava, livre; e um motor anterior à trava não manda o campo", () => {
    expect(travaDeOutraPessoa({ lock: null }, "x")).toBeNull();
    expect(travaDeOutraPessoa({}, "x")).toBeNull();
  });

  it("trava sem nome nunca desabilita sem dizer por quem", () => {
    expect(travaDeOutraPessoa(trava("sub-da-ana", ""), "sub-do-bruno")).toBe("outra pessoa");
  });
});

describe("SquadSessionCard — export de log de auditoria (R-09)", () => {
  /* ⭐ Default-off: sem `onDownloadLog` o item não existe. É esse `undefined`
     que o pai passa quando AUDIT_EXPORT está desligado — e é o que impede um
     404 chegar ao usuário, já que a rota não existe no api-ai-squad. */
  it("sem o handler, o item não aparece no menu", () => {
    render(<SquadSessionCard {...makeProps()} />);
    expect(screen.queryByText("Baixar auditoria")).not.toBeInTheDocument();
  });

  it("com o handler, o item aparece e dispara a ação sem abrir a sessão", () => {
    const onDownloadLog = vi.fn();
    const onOpen = vi.fn();
    render(<SquadSessionCard {...makeProps({ onDownloadLog, onOpen })} />);
    fireEvent.click(screen.getByText("Baixar auditoria"));
    expect(onDownloadLog).toHaveBeenCalledTimes(1);
    expect(onOpen).not.toHaveBeenCalled();
  });
});

describe("SquadSessionCard — exportar relatório de LLM (EX-07)", () => {
  /* Sem o handler o item não existe: é o `undefined` que o pai passa para quem não é
     `mjv-admin` (escondido, não desabilitado). */
  it("sem o handler, o item não aparece no menu", () => {
    render(<SquadSessionCard {...makeProps()} />);
    expect(screen.queryByText("Exportar relatório de LLM")).not.toBeInTheDocument();
  });

  it("com o handler, o item aparece e dispara a ação sem abrir a sessão", () => {
    const onExportLlmReport = vi.fn();
    const onOpen = vi.fn();
    render(<SquadSessionCard {...makeProps({ onExportLlmReport, onOpen })} />);
    fireEvent.click(screen.getByText("Exportar relatório de LLM"));
    expect(onExportLlmReport).toHaveBeenCalledTimes(1);
    // `stopPropagation`: o card inteiro é clicável e abriria o canvas junto.
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("com a sessão rodando o item some junto com o menu", () => {
    render(
      <SquadSessionCard
        {...makeProps({ session: { ...SESSION, status: "running" }, onExportLlmReport: vi.fn() })}
      />,
    );
    expect(screen.queryByText("Exportar relatório de LLM")).not.toBeInTheDocument();
  });
});
