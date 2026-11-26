/**
 * A seção Dossiês do Estúdio, agora sobre o banco.
 *
 * O `acervo` é o único dublê, e ele chega por PROP: `useStudioDossiers` é montado pelo
 * `ComposeView`, não por este componente. Entregar um acervo declarado deixa medir
 * exatamente o que esta tela decide — qual gesto chama qual mutação, o que ela esconde
 * de quem não cura, e o que ela faz quando o servidor recusa. O transporte e a ordem
 * "rota antes do store" têm suíte própria (`dossiers-api.test.ts`,
 * `use-studio-dossiers.test.ts`).
 *
 * ⚠ **A coluna da árvore entra RECOLHIDA** (`Coluna.abertaAoEntrar` é `false` por
 * padrão) e o conteúdo dela fica `aria-hidden`, o que esconde a subárvore das consultas
 * por papel. Por isso todo teste daqui começa pelo "Expandir" — não é cerimônia, é o
 * estado real da tela ao entrar.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { StudioDossier } from "../lib/studio-types";
import { KnowledgeExplorer } from "./KnowledgeExplorer";

const held = vi.hoisted(() => ({
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  toastSuccess: vi.fn(),
  confirmResult: true,
}));

vi.mock("sonner", () => ({
  toast: { error: held.toastError, info: held.toastInfo, success: held.toastSuccess },
}));
vi.mock("@/hooks/use-confirm", () => ({
  useConfirm: () => () => Promise.resolve(held.confirmResult),
}));

const acervo = vi.hoisted(() => ({
  dossiers: [] as unknown[],
  loading: false,
  error: null as string | null,
  criarDossie: vi.fn(),
  renomearDossie: vi.fn(),
  apagarDossie: vi.fn(),
  restaurarDossie: vi.fn(),
  salvarSlice: vi.fn(),
  extrairTexto: vi.fn(),
  apagarSlice: vi.fn(),
  moverSlice: vi.fn(),
  carregarCorpo: vi.fn(),
}));

function slice(over: Partial<StudioDossier["slices"][number]> = {}) {
  return {
    slice: "Pix",
    filename: "01-pix.md",
    ordinal: 1,
    size: 120,
    updatedAt: "2026-09-20T10:00:00",
    sources: [],
    ...over,
  };
}

function dossie(over: Partial<StudioDossier> = {}): StudioDossier {
  return {
    slug: "open-finance",
    name: "Open Finance",
    description: "",
    origin: "panel",
    updatedAt: "2026-09-20T10:00:00",
    slices: [slice()],
    ...over,
  };
}

/** Monta e abre a coluna da árvore — o ponto de partida de quase todo gesto. */
async function abre(props: Record<string, unknown> = {}) {
  const user = userEvent.setup();
  const r = render(
    <KnowledgeExplorer
      acervo={{ ...acervo, salvando: false, recarregar: vi.fn() } as never}
      query=""
      canUpload
      {...props}
    />,
  );
  const expandir = screen.queryByRole("button", { name: "Expandir" });
  if (expandir) await user.click(expandir);
  const lateral = () => within(r.container.querySelector("aside")!);
  /** O ⋮ de um nó da árvore, na ordem em que a árvore os lista. */
  const menuDoNo = (i: number) => lateral().getAllByRole("button", { name: "Mais opções" })[i];
  return { user, lateral, menuDoNo, ...r };
}

beforeEach(() => {
  vi.clearAllMocks();
  held.confirmResult = true;
  acervo.dossiers = [dossie()];
  acervo.loading = false;
  acervo.error = null;
  acervo.criarDossie.mockResolvedValue({ slug: "x" });
  acervo.renomearDossie.mockResolvedValue({ slug: "x" });
  acervo.apagarDossie.mockResolvedValue([]);
  acervo.salvarSlice.mockResolvedValue({ filename: "x" });
  acervo.extrairTexto.mockResolvedValue("# Texto extraído");
  acervo.apagarSlice.mockResolvedValue([]);
  acervo.moverSlice.mockResolvedValue(undefined);
  acervo.carregarCorpo.mockResolvedValue(true);
});

describe("o acervo vem da rota", () => {
  it("monta a árvore com os dossiês que o hook trouxe", async () => {
    acervo.dossiers = [dossie(), dossie({ slug: "b", name: "Open Banking", slices: [] })];

    const { lateral } = await abre();

    expect(lateral().getByText("Open Finance")).toBeInTheDocument();
    expect(lateral().getByText("Open Banking")).toBeInTheDocument();
  });

  it("carregando diz que está carregando — não mostra árvore vazia", async () => {
    /* Uma árvore vazia durante o carregamento diz à pessoa que o acervo está vazio,
       que é a leitura errada e a que mais assusta. */
    acervo.dossiers = [];
    acervo.loading = true;

    const { lateral } = await abre();

    expect(lateral().getByText(/Carregando o acervo/)).toBeInTheDocument();
  });

  it("erro de rede é NOMEADO — nunca uma árvore vazia em silêncio", async () => {
    acervo.dossiers = [];
    acervo.error = "500 Internal Server Error";

    const { lateral } = await abre();

    expect(lateral().getByText(/Não foi possível carregar o acervo/)).toBeInTheDocument();
    expect(lateral().getByText(/500/)).toBeInTheDocument();
  });
});

describe("criar dossiê", () => {
  it("o identificador vem do nome, e o diálogo avisa que ele não muda depois", async () => {
    const { user } = await abre();

    await user.click(screen.getByRole("button", { name: "Nova pasta" }));
    await user.type(screen.getByLabelText("Nome do dossiê"), "Regulação PIX");
    await user.click(screen.getByRole("button", { name: "Criar" }));

    expect(acervo.criarDossie).toHaveBeenCalledWith("regulacao-pix", {
      name: "Regulação PIX",
    });
  });

  it("nome que não produz identificador é recusado antes de sair da tela", async () => {
    const { user } = await abre();

    await user.click(screen.getByRole("button", { name: "Nova pasta" }));
    await user.type(screen.getByLabelText("Nome do dossiê"), "—");
    await user.click(screen.getByRole("button", { name: "Criar" }));

    expect(acervo.criarDossie).not.toHaveBeenCalled();
    expect(held.toastError).toHaveBeenCalled();
  });
});

describe("os gestos que o banco não sustenta saíram da interface", () => {
  it('"Nova subpasta" e "Mover" não estão no menu do dossiê (D-5)', async () => {
    // O dossiê não aninha: não há coluna de pasta-mãe em `ai_crew.dossier`.
    const { user, menuDoNo } = await abre();

    await user.click(menuDoNo(0));

    expect(screen.getAllByRole("menuitem").map((n) => n.textContent)).toEqual([
      "Editar",
      "Apagar",
    ]);
  });

  it("o upload aceita texto, PDF e Office", async () => {
    /* `dossier_slice_version.body` é TEXTO: PDF e Office passam pela extração no
       servidor e entram como o texto extraído (item 7.5, 31/10). */
    await abre();
    expect(screen.getByLabelText("Enviar arquivo")).toHaveAttribute(
      "accept",
      ".md,.txt,.pdf,.docx,.pptx,.xlsx",
    );
  });

  it("um PDF vira o texto extraído no servidor, gravado como .md", async () => {
    const { user } = await abre();
    const pdf = new File([new Uint8Array([37, 80, 68, 70])], "Relatório Anual.pdf", {
      type: "application/pdf",
    });

    await user.upload(screen.getByLabelText("Enviar arquivo"), pdf);

    await waitFor(() => expect(acervo.extrairTexto).toHaveBeenCalledWith(pdf));
    expect(acervo.salvarSlice).toHaveBeenCalledWith("open-finance", "Relatório Anual.md", {
      slice: "Relatório Anual",
      body: "# Texto extraído",
    });
  });

  it("a extração que falha não grava nada", async () => {
    acervo.extrairTexto.mockRejectedValue(new Error("não conseguimos ler este arquivo"));
    const { user } = await abre();
    const xlsx = new File(["PK"], "planilha.xlsx");

    await user.upload(screen.getByLabelText("Enviar arquivo"), xlsx);

    await waitFor(() => expect(acervo.extrairTexto).toHaveBeenCalled());
    expect(acervo.salvarSlice).not.toHaveBeenCalled();
  });
});

describe("arquivar", () => {
  it("apagar o dossiê chama a rota com o slug", async () => {
    const { user, menuDoNo } = await abre();

    await user.click(menuDoNo(0));
    await user.click(screen.getByRole("menuitem", { name: "Apagar" }));

    await waitFor(() => expect(acervo.apagarDossie).toHaveBeenCalledWith("open-finance"));
  });

  it("recusar a confirmação não chama rota nenhuma", async () => {
    held.confirmResult = false;
    const { user, menuDoNo } = await abre();

    await user.click(menuDoNo(0));
    await user.click(screen.getByRole("menuitem", { name: "Apagar" }));

    await waitFor(() => expect(acervo.apagarDossie).not.toHaveBeenCalled());
  });

  it("409 por uso abre diálogo NOMEANDO os agentes, e o dossiê FICA na árvore", async () => {
    /* "Está em uso por 3 agentes" não deixa ninguém resolver nada: a pessoa precisa
       saber em quais fichas desfazer o vínculo (R25). */
    acervo.apagarDossie.mockResolvedValue([
      { tipo: "expert", slug: "analista", name: "Analista de risco" },
      { tipo: "expert", slug: "estrategista", name: "Estrategista" },
    ]);
    const { user, lateral, menuDoNo } = await abre();

    await user.click(menuDoNo(0));
    await user.click(screen.getByRole("menuitem", { name: "Apagar" }));

    const dialogo = await screen.findByRole("dialog");
    expect(within(dialogo).getByText("Analista de risco")).toBeInTheDocument();
    expect(within(dialogo).getByText("Estrategista")).toBeInTheDocument();
    expect(lateral().getByText("Open Finance")).toBeInTheDocument();
  });
});

describe("abrir um documento é assíncrono", () => {
  it("busca o corpo e só então monta o painel", async () => {
    const { user, lateral } = await abre();

    await user.click(lateral().getByRole("button", { name: "Open Finance" }));
    await user.click(await lateral().findByRole("button", { name: "Pix" }));

    await waitFor(() =>
      expect(acervo.carregarCorpo).toHaveBeenCalledWith("open-finance", "01-pix.md"),
    );
  });

  it("corpo que não resolve NÃO abre o painel", async () => {
    // Painel sem texto é indistinguível de documento em branco, e mandaria a pessoa
    // editar o que ela não leu.
    acervo.carregarCorpo.mockResolvedValue(false);
    const { user, lateral } = await abre();

    await user.click(lateral().getByRole("button", { name: "Open Finance" }));
    await user.click(await lateral().findByRole("button", { name: "Pix" }));

    await waitFor(() => expect(acervo.carregarCorpo).toHaveBeenCalled());
    expect(screen.queryByLabelText("Descrição")).not.toBeInTheDocument();
  });

  it("corpo já em mãos não pede de novo", async () => {
    acervo.dossiers = [dossie({ slices: [slice({ body: "# Pix" })] })];
    const { user, lateral } = await abre();

    await user.click(lateral().getByRole("button", { name: "Open Finance" }));
    await user.click(await lateral().findByRole("button", { name: "Pix" }));

    await waitFor(() => expect(screen.getByLabelText("Descrição")).toBeInTheDocument());
    expect(acervo.carregarCorpo).not.toHaveBeenCalled();
  });
});

describe("dossiê do repositório é leitura", () => {
  it("as ações existem e RECUSAM nomeando o motivo", async () => {
    /* Antes elas sumiam, e a linha do repositório era a única sem ⋮ no hover. Mostrar
       e recusar com a razão ensina; sumir deixa a pessoa procurando o botão. */
    acervo.dossiers = [dossie({ origin: "files" })];
    const { user, menuDoNo } = await abre();

    await user.click(menuDoNo(0));
    await user.click(screen.getByRole("menuitem", { name: "Editar" }));

    expect(acervo.renomearDossie).not.toHaveBeenCalled();
    expect(held.toastInfo).toHaveBeenCalledWith(
      expect.stringContaining("Renomear"),
      expect.objectContaining({ description: expect.stringContaining("repositório") }),
    );
  });

  it("não aparece entre os destinos de mover", async () => {
    // Oferecer um destino que a gravação recusa é desenhar o erro na tela.
    acervo.dossiers = [
      dossie({ slices: [slice({ body: "# Pix" })] }),
      dossie({ slug: "ingerido", name: "Ingerido", origin: "files", slices: [] }),
    ];
    const { user, lateral, menuDoNo } = await abre();

    await user.click(lateral().getByRole("button", { name: "Open Finance" }));
    await lateral().findByRole("button", { name: "Pix" });
    // 0 = Open Finance, 1 = o documento dentro dela, 2 = Ingerido.
    await user.click(menuDoNo(1));
    await user.click(screen.getByRole("menuitem", { name: "Mover" }));

    await user.click(screen.getByLabelText("Dossiê de destino"));
    expect(screen.queryByRole("option", { name: "Ingerido" })).not.toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Open Finance" })).toBeInTheDocument();
  });
});

describe("Descrição do documento", () => {
  it("o Salvar grava a descrição no PUT da slice, sem mover", async () => {
    acervo.dossiers = [dossie({ slices: [slice({ body: "# Pix" })] })];
    const { user, lateral } = await abre();

    await user.click(lateral().getByRole("button", { name: "Open Finance" }));
    await user.click(await lateral().findByRole("button", { name: "Pix" }));
    const campo = await screen.findByLabelText("Descrição");
    await user.clear(campo);
    await user.type(campo, "Regras do arranjo");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() =>
      expect(acervo.salvarSlice).toHaveBeenCalledWith("open-finance", "01-pix.md", {
        slice: "Pix",
        body: "# Pix",
        sources: [],
        description: "Regras do arranjo",
      }),
    );
    expect(acervo.moverSlice).not.toHaveBeenCalled();
  });

  it("a descrição gravada aparece no lugar da derivada das fontes", async () => {
    acervo.dossiers = [
      dossie({ slices: [slice({ body: "# Pix", description: "Regras do arranjo" })] }),
    ];
    const { user, lateral } = await abre();

    await user.click(lateral().getByRole("button", { name: "Open Finance" }));
    await user.click(await lateral().findByRole("button", { name: "Pix" }));

    expect(await screen.findByLabelText("Descrição")).toHaveValue("Regras do arranjo");
  });
});

describe("quem não cura o acervo", () => {
  it("vê a árvore e não vê nenhuma porta de escrita", async () => {
    /* Esconder não é controle de acesso — quem barra é o `require_mjv_admin` das sete
       rotas. Mas anunciar uma ação que o papel nunca terá é pior que não anunciá-la. */
    const { lateral } = await abre({ canUpload: false });

    expect(lateral().getByText("Open Finance")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nova pasta" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Enviar arquivo")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mais opções" })).not.toBeInTheDocument();
  });

  it("o painel do documento abre em LEITURA", async () => {
    acervo.dossiers = [dossie({ slices: [slice({ body: "# Pix" })] })];
    const { user, lateral } = await abre({ canUpload: false });

    await user.click(lateral().getByRole("button", { name: "Open Finance" }));
    await user.click(await lateral().findByRole("button", { name: "Pix" }));

    await waitFor(() => expect(screen.getByLabelText("Descrição")).toBeInTheDocument());
    // `onSave` omitido torna o painel inteiro leitura — é o contrato que o docstring
    // dele já promete, e que antes ninguém usava.
    expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
  });
});
