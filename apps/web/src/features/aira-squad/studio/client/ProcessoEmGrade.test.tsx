import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { CelulaDoCliente } from "../../lib/use-comportamentos";
import type { ModuleFace, PhaseModuleInfo } from "../compose/page/phase-module";
import type { PhaseSpec, StudioPhase, StudioRecipeRole } from "../lib/studio-types";
import { ProcessoEmGrade } from "./ProcessoEmGrade";

/* A grade sozinha: numa fase que busca na web (a fixture do estúdio não tem nenhuma) e
   com a versão do cliente da tarefa e da busca por fase, que a ficha busca e a grade só
   mostra e abre. */

const ANA: ModuleFace = { slug: "ana", name: "Ana", avatarSrc: undefined } as ModuleFace;
const ROLES: StudioRecipeRole[] = [
  { roleId: "analyst", archetype: "expert", hint: "", minCount: null, maxCount: null, ordinal: 0 },
];
const spec = (parcial: Partial<PhaseSpec>) =>
  ({ name: "Leitura", primitive: "parallel-inquiry", participants: ["ana"], tasks: {}, task: "", inject: null, ...parcial }) as PhaseSpec;
const info = (parcial: Partial<PhaseModuleInfo>) =>
  ({ phaseId: "1", index: 1, title: "Leitura", primitive: "parallel-inquiry", faces: [ANA], seats: 1, vacant: 0, whoLabel: "1 agente", ...parcial }) as PhaseModuleInfo;

const montar = (web: boolean, celula: CelulaDoCliente, onEditar = vi.fn()) => {
  const fases: StudioPhase[] = [
    { phaseId: "1", ordinal: 0, spec: spec({ task: "Leia a jornada.", inject: web ? ({ web: true } as PhaseSpec["inject"]) : null }) },
  ];
  render(
    <ProcessoEmGrade
      fases={fases}
      resumoDasFases={[info({})]}
      roles={ROLES}
      occupants={{ analyst: [ANA] }}
      nomeDoCliente="Autocompara"
      celulaDe={() => celula}
      onEditar={onEditar}
    />,
  );
  return { onEditar };
};

/* As marcas pequenas ao lado do rosto (23/10): o check quando o cliente mudou a célula,
   o globo aceso quando o agente busca. A célula não tem mais botão de globo. */
const marcas = (botao: HTMLElement) => ({
  check: botao.querySelector("svg.text-success"),
  globo: botao.querySelector("svg.text-info"),
});

describe("ProcessoEmGrade", () => {
  it("a tarefa do cliente vale no lugar da do squad, com o check, e a busca do squad põe o globo", () => {
    montar(true, { tarefa: "Fale em payback.", busca: null });
    const marca = screen.getByRole("button", { name: "Ana participa da fase 1" });
    expect(marca).toHaveAccessibleDescription(
      /^Tarefa para Autocompara: Fale em payback\. Busca na web nesta fase\. Fontes: qualquer fonte pública\. Clique para definir a tarefa e a busca na web para Autocompara\./,
    );
    expect(marcas(marca).check).not.toBeNull();
    expect(marcas(marca).globo).not.toBeNull();
    expect(screen.queryByRole("button", { name: /busca na web de Ana/ })).toBeNull();
  });

  it("sem versão do cliente e sem busca, a célula é só o rosto", () => {
    montar(false, { tarefa: "", busca: null });
    const marca = screen.getByRole("button", { name: "Ana participa da fase 1" });
    expect(marca).toHaveAccessibleDescription(/^Tarefa da fase: Leia a jornada\. Clique para definir/);
    expect(marca.querySelectorAll("svg")).toHaveLength(0);
    expect(within(screen.getByRole("table", { name: "Agentes por fase" })).getAllByRole("rowheader")).toHaveLength(2);
  });

  it("a busca do squad sem mudança do cliente põe o globo, sem o check", () => {
    montar(true, { tarefa: "", busca: null });
    const marca = screen.getByRole("button", { name: "Ana participa da fase 1" });
    expect(marcas(marca).check).toBeNull();
    expect(marcas(marca).globo).not.toBeNull();
  });

  it("a busca do cliente vale no lugar da do squad, inclusive a que não busca, e acende o check", () => {
    montar(true, { tarefa: "", busca: { pergunta: "", qualquerFonte: false, sites: [] } });
    const marca = screen.getByRole("button", { name: "Ana participa da fase 1" });
    expect(marca).toHaveAccessibleDescription(/Não busca na web nesta fase, para Autocompara\./);
    expect(marcas(marca).check).not.toBeNull();
    expect(marcas(marca).globo).toBeNull();
  });

  /* `leitura.web` como lista (21/10): o globo é de QUEM busca, com a pergunta no
     cartão; quem participa sem buscar fica sem globo, e o orquestrador nunca o leva. */
  it("com a lista de quem busca, só quem busca leva o globo, e a pergunta vai na descrição", () => {
    const BIA: ModuleFace = { slug: "bia", name: "Bia", avatarSrc: undefined } as ModuleFace;
    const fases: StudioPhase[] = [
      {
        phaseId: "1",
        ordinal: 0,
        spec: spec({
          participants: ["ana", "bia"],
          inject: {
            dossier: null,
            methods: null,
            record: null,
            direct: null,
            prior: [],
            lens: null,
            web: { ana: { pergunta: "os três últimos movimentos de preço", qualquerFonte: true, sites: ["bcb.gov.br"] } },
          },
        }),
      },
    ];
    render(
      <ProcessoEmGrade
        fases={fases}
        resumoDasFases={[info({ faces: [ANA, BIA], seats: 2, whoLabel: "2 agentes" })]}
        roles={ROLES}
        occupants={{ analyst: [ANA, BIA] }}
        nomeDoCliente="Autocompara"
        onEditar={vi.fn()}
      />,
    );
    const ana = screen.getByRole("button", { name: "Ana participa da fase 1" });
    expect(ana).toHaveAccessibleDescription(/Busca na web nesta fase\. Pergunta de busca: os três últimos movimentos de preço Fontes: qualquer fonte pública, bcb\.gov\.br\./);
    expect(marcas(ana).globo).not.toBeNull();
    const bia = screen.getByRole("button", { name: "Bia participa da fase 1" });
    expect(bia).not.toHaveAccessibleDescription(/Busca na web/);
    expect(marcas(bia).globo).toBeNull();
  });

  it("o rosto abre o popup da célula, com a tarefa e a busca do squad", async () => {
    const user = userEvent.setup();
    const { onEditar } = montar(true, { tarefa: "", busca: null });
    await user.click(screen.getByRole("button", { name: "Ana participa da fase 1" }));
    expect(onEditar).toHaveBeenCalledWith({
      faseId: "1",
      fase: "Fase 1 · Leitura",
      face: ANA,
      tarefaDoSquad: { rotulo: "Tarefa da fase", texto: "Leia a jornada." },
      buscaDoSquad: { pergunta: "", qualquerFonte: true, sites: [] },
    });
  });

  /* 23/10: os agentes são um painel fora da moldura, que recolhe nos rostos como a lista
     de agentes do Studio; o nome segue no cabeçalho da linha para o leitor de tela. */
  it("o painel dos agentes entra no rail, o chevron o abre, e o nome segue no cabeçalho da linha", async () => {
    const user = userEvent.setup();
    montar(false, { tarefa: "", busca: null });
    const linhaDaAna = screen.getByRole("rowheader", { name: "Ana" });
    expect(linhaDaAna).toHaveClass("w-16");
    expect(linhaDaAna).not.toHaveClass("border-l");
    expect(screen.getByRole("button", { name: "Expandir" })).toHaveAttribute("aria-expanded", "false");
    await user.click(screen.getByRole("button", { name: "Expandir" }));
    expect(linhaDaAna).toHaveClass("w-[264px]");
    expect(screen.getByRole("button", { name: "Recolher" })).toHaveAttribute("aria-expanded", "true");
    /* A moldura começa na primeira fase. */
    expect(screen.getByRole("columnheader", { name: /Leitura/ })).toHaveClass("border-l", "rounded-tl-lg");
  });

  it("o rosto do orquestrador leva o ponto âmbar, na linha e na célula em que ele age", () => {
    const fases: StudioPhase[] = [{ phaseId: "1", ordinal: 0, spec: spec({ participants: [], task: "Triagem." }) }];
    render(
      <ProcessoEmGrade
        fases={fases}
        resumoDasFases={[info({ faces: [], seats: 0, whoLabel: "" })]}
        roles={ROLES}
        occupants={{ analyst: [ANA] }}
        nomeDoCliente="Autocompara"
        onEditar={vi.fn()}
      />,
    );
    const ponto = "span.bg-warning.size-2\\.5";
    expect(screen.getByRole("rowheader", { name: /Orquestrador/ }).querySelector(ponto)).not.toBeNull();
    expect(screen.getByRole("button", { name: "Orquestrador conduz a fase 1" }).querySelector(ponto)).not.toBeNull();
    expect(screen.getByRole("rowheader", { name: "Ana" }).querySelector(ponto)).toBeNull();
  });

  it("o número da fase fica fora da moldura, numa linha acima, e não no cabeçalho da coluna", () => {
    montar(false, { tarefa: "", busca: null });
    const cabecalho = screen.getByRole("columnheader", { name: /Leitura/ });
    expect(cabecalho).not.toHaveTextContent(/^1/);
    const linhaDosNumeros = screen.getByText("1").closest("tr");
    expect(linhaDosNumeros).toHaveAttribute("aria-hidden");
    expect(linhaDosNumeros).not.toBe(cabecalho.closest("tr"));
  });
});
