import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AttachmentRef } from "@/features/workspaces/components/attachments/types";
import type { ClientLayer, ClientLayerResumo } from "../lib/use-client-layer";
import { GuardarAnexoDialog } from "./GuardarAnexoDialog";

/* Spec 2026-10-20-anexos §5.2: o anexo da sessão vira documento do cliente pela rota de
   documentos que já existe. A camada é dublê; o que se mede é o diálogo e o que ele grava. */
const camada = vi.hoisted(() => ({
  criarDocumento: vi.fn(),
  resumo: null as unknown as ClientLayerResumo,
  dossies: [] as { id: string; nome: string; atualizadoEm: string }[],
}));
vi.mock("../lib/use-client-layer", () => ({
  useClientLayer: () =>
    ({
      criarDocumento: camada.criarDocumento,
      data: { diretrizes: null, documentos: [], dossies: camada.dossies },
    }) as unknown as ClientLayer,
  useClientLayerResumo: () => ({ data: camada.resumo, loading: false, recarregar: () => {} }),
}));

const ANEXO: AttachmentRef = {
  kind: "file",
  id: "a-md",
  name: "briefing.md",
  size: 10,
  file: new File(["# Briefing do gerente"], "briefing.md", { type: "text/markdown" }),
};

function Tela({ onGuardado = vi.fn(), onOpenChange = vi.fn() }) {
  return (
    <GuardarAnexoDialog
      anexo={ANEXO}
      tenantId="t-autocompara"
      nomeDoCliente="Autocompara"
      onOpenChange={onOpenChange}
      onGuardado={onGuardado}
    />
  );
}

beforeEach(() => {
  camada.criarDocumento = vi.fn(async () => ({ id: "doc-1" }));
  camada.dossies = [];
  camada.resumo = {
    diretrizes: true,
    documentos: 2,
    squads: [
      { slug: "s1", nome: "Diagnóstico & Ideação", diretrizes: false, documentos: 0 },
      { slug: "s2", nome: "Ideação da solução", diretrizes: false, documentos: 0 },
    ],
    agentes: [],
  };
});

describe("GuardarAnexoDialog", () => {
  it("abre com o nome do arquivo e o alcance do documento", () => {
    render(<Tela />);
    expect(screen.getByRole("heading", { name: "Guardar nos documentos de Autocompara" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nome")).toHaveValue("briefing");
    expect(
      screen.getByText(
        "Os agentes de todos os squads de Autocompara podem consultar este documento em qualquer sessão.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Para que serve")).toHaveAccessibleDescription(
      "O agente escolhe o que abrir por esta frase.",
    );
    expect(
      screen.getByText("Se o arquivo tiver dado pessoal, anonimize antes de guardar: os agentes leem o texto como está."),
    ).toBeInTheDocument();
  });

  it("Guardar documento fica apagado sem para que serve", async () => {
    const user = userEvent.setup();
    render(<Tela />);
    const guardar = screen.getByRole("button", { name: "Guardar documento" });
    expect(guardar).toBeDisabled();
    await user.type(screen.getByLabelText("Para que serve"), "O pedido do gerente");
    expect(guardar).toBeEnabled();
  });

  it("guardar cria o documento do cliente com o texto do anexo", async () => {
    const user = userEvent.setup();
    const onGuardado = vi.fn();
    const onOpenChange = vi.fn();
    render(<Tela onGuardado={onGuardado} onOpenChange={onOpenChange} />);
    await user.type(screen.getByLabelText("Para que serve"), "O pedido do gerente");
    await user.click(screen.getByRole("button", { name: "Guardar documento" }));
    expect(camada.criarDocumento).toHaveBeenCalledWith({
      nome: "briefing",
      descricao: "O pedido do gerente",
      corpoMd: "# Briefing do gerente",
      origem: "arquivo",
      arquivo: "briefing.md",
    });
    expect(onGuardado).toHaveBeenCalledWith("a-md");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("arquivo que não se lê não deixa o botão preso em Guardando…", async () => {
    const user = userEvent.setup();
    const quebrado = new File(["x"], "briefing.md");
    quebrado.text = () => Promise.reject(new DOMException("não lido", "NotReadableError"));
    render(
      <GuardarAnexoDialog
        anexo={{ ...ANEXO, file: quebrado }}
        tenantId="t-autocompara"
        nomeDoCliente="Autocompara"
        onOpenChange={vi.fn()}
        onGuardado={vi.fn()}
      />,
    );
    await user.type(screen.getByLabelText("Para que serve"), "O pedido do gerente");
    await user.click(screen.getByRole("button", { name: "Guardar documento" }));
    expect(await screen.findByRole("button", { name: "Guardar documento" })).toBeEnabled();
    expect(camada.criarDocumento).not.toHaveBeenCalled();
  });

  it("se a gravação falha, o diálogo fica aberto e o anexo não conta como guardado", async () => {
    const user = userEvent.setup();
    camada.criarDocumento = vi.fn(async () => null);
    const onGuardado = vi.fn();
    const onOpenChange = vi.fn();
    render(<Tela onGuardado={onGuardado} onOpenChange={onOpenChange} />);
    await user.type(screen.getByLabelText("Para que serve"), "O pedido do gerente");
    await user.click(screen.getByRole("button", { name: "Guardar documento" }));
    expect(onGuardado).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(screen.getByRole("button", { name: "Guardar documento" })).toBeEnabled();
  });

  /* Com dossiês do cliente (spec 2026-10-20 §10.1) o anexo vai para um deles, escolhido
     aqui; sem a escolha ele cairia em Sem dossiê. */
  it("com dossiês, pede em qual guardar e grava nele", async () => {
    const user = userEvent.setup();
    camada.dossies = [
      { id: "ds-pes", nome: "Pesquisa de mercado", atualizadoEm: "" },
      { id: "ds-op", nome: "Operação de emissão", atualizadoEm: "" },
    ];
    render(<Tela />);
    const dossie = screen.getByLabelText("Dossiê");
    expect(dossie).toHaveValue("ds-op");
    await user.selectOptions(dossie, "ds-pes");
    await user.type(screen.getByLabelText("Para que serve"), "O pedido do gerente");
    await user.click(screen.getByRole("button", { name: "Guardar documento" }));
    expect(camada.criarDocumento).toHaveBeenCalledWith(expect.objectContaining({ dossie: "ds-pes" }));
  });

  it("sem dossiês, não pergunta", () => {
    render(<Tela />);
    expect(screen.queryByLabelText("Dossiê")).not.toBeInTheDocument();
  });
});
