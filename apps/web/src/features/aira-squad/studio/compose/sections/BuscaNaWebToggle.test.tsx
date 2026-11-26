import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { BuscaNaWebToggle, buscaNaWeb, comBuscaNaWeb } from "./BuscaNaWebToggle";
import {
  BUSCA_LIVRE,
  alternaBuscaDe,
  buscaDe,
  buscaDoAgente,
  comBuscaDoAgente,
  comPerguntaDeBusca,
  doArquivo,
  paraOArquivo,
  perguntaDe,
  quemBusca,
  semBuscaDe,
} from "./busca-na-web";
import { PhaseSeats } from "./PhaseSeats";
import { seatRows, toggleSeatRow } from "./phase-seats";
import type { ModuleFace } from "../page/phase-module";
import type { BuscaDoAgente, PhaseSpec, StudioRecipeRole } from "../../lib/studio-types";

/* A torneira `leitura.web` da fase (spec 2026-10-19 §10.4 e §10.4.3): `true` (todos),
   ou o mapa de quem busca com a pergunta e os sites; a tela decide pessoa a pessoa no
   globo da linha de "Quem participa". */

const ANA: ModuleFace = { slug: "ana", name: "Ana", avatarSrc: undefined } as ModuleFace;
const BIA: ModuleFace = { slug: "bia", name: "Bia", avatarSrc: undefined } as ModuleFace;
const ROLES: StudioRecipeRole[] = [
  { roleId: "analyst", archetype: "expert", hint: "", minCount: null, maxCount: null, ordinal: 0 },
];
const OCCUPANTS = { analyst: [ANA, BIA] };

const spec = (parcial: Partial<PhaseSpec>): PhaseSpec => ({
  name: "Leitura",
  primitive: "parallel-inquiry",
  variant: null,
  participants: ["ana", "bia"],
  tasks: {},
  rounds: [],
  slots: {},
  gate: null,
  hitl: false,
  artifact: null,
  fields: null,
  inject: null,
  budget: null,
  units: null,
  unit: null,
  unitsFrom: null,
  consolidate: null,
  rationale: {},
  ...parcial,
});
const linhas = (s: PhaseSpec) => seatRows(s, ROLES, OCCUPANTS);
const comQuem = (web: Record<string, BuscaDoAgente>): PhaseSpec["inject"] => ({
  dossier: null,
  methods: null,
  record: null,
  direct: null,
  prior: [],
  lens: null,
  web,
});
const livre = (pergunta = ""): BuscaDoAgente => ({ pergunta, qualquerFonte: true, sites: [] });

describe("buscaNaWeb / comBuscaNaWeb", () => {
  it("sem inject, ou com web ausente ou null, a fase não busca", () => {
    expect(buscaNaWeb(spec({ inject: null }))).toBe(false);
    expect(
      buscaNaWeb(spec({ inject: { dossier: 1, methods: null, record: null, direct: null, prior: [], lens: null } })),
    ).toBe(false);
  });

  it("ligar numa fase sem inject cria o bloco inteiro com os outros campos nulos", () => {
    const ligada = comBuscaNaWeb(spec({ inject: null }), true);
    expect(ligada.inject).toEqual({
      dossier: null,
      methods: null,
      record: null,
      direct: null,
      prior: [],
      lens: null,
      web: true,
    });
    expect(buscaNaWeb(ligada)).toBe(true);
  });

  it("desligar grava null e preserva as outras torneiras", () => {
    const base = spec({
      inject: { dossier: 2, methods: false, record: null, direct: null, prior: [], lens: null, web: true },
    });
    const desligada = comBuscaNaWeb(base, false);
    expect(desligada.inject).toEqual({ ...base.inject, web: null });
  });
});

describe("quem busca", () => {
  it("com `true` todo participante busca, livre", () => {
    const s = comBuscaNaWeb(spec({}), true);
    expect(quemBusca(s, linhas(s))).toEqual(["ana", "bia"]);
    expect(buscaDe(s, "ana")).toBe(true);
    expect(buscaDoAgente(s, "ana")).toEqual(BUSCA_LIVRE);
  });

  it("tirar uma pessoa de `true` vira o mapa só com as outras; devolver todas volta a `true`", () => {
    const s = comBuscaNaWeb(spec({}), true);
    const semBia = alternaBuscaDe(s, linhas(s), "bia");
    expect(semBia.inject?.web).toEqual({ ana: livre() });
    expect(buscaDe(semBia, "bia")).toBe(false);
    const deVolta = alternaBuscaDe(semBia, linhas(semBia), "bia");
    expect(deVolta.inject?.web).toBe(true);
  });

  it("tirar a última pessoa desliga a fase", () => {
    const s = spec({ inject: comQuem({ ana: livre() }) });
    expect(comBuscaDoAgente(s, linhas(s), "ana", null).inject?.web).toBeNull();
  });

  it("quem não participa não entra na busca", () => {
    const s = spec({ participants: ["ana"], inject: { web: true } as PhaseSpec["inject"] });
    expect(quemBusca(s, linhas(s))).toEqual(["ana"]);
    expect(alternaBuscaDe(s, linhas(s), "bia")).toBe(s);
  });

  it("a pergunta e os sites ligam a pessoa e mantêm o mapa, mesmo com todo mundo buscando", () => {
    const s = comBuscaNaWeb(spec({}), true);
    const com = comBuscaDoAgente(s, linhas(s), "ana", {
      pergunta: "  preços dos concorrentes ",
      qualquerFonte: false,
      sites: ["bcb.gov.br", " ", "bcb.gov.br"],
    });
    expect(com.inject?.web).toEqual({
      ana: { pergunta: "preços dos concorrentes", qualquerFonte: false, sites: ["bcb.gov.br"] },
      bia: livre(),
    });
    expect(perguntaDe(com, "ana")).toBe("preços dos concorrentes");
    // Voltar à busca livre de todo mundo volta a `true`.
    expect(comBuscaDoAgente(com, linhas(com), "ana", BUSCA_LIVRE).inject?.web).toBe(true);
    // Só a pergunta mantém os sites.
    const soPergunta = comPerguntaDeBusca(com, linhas(com), "ana", "margens");
    expect(soPergunta.inject?.web).toEqual({
      ana: { pergunta: "margens", qualquerFonte: false, sites: ["bcb.gov.br"] },
      bia: livre(),
    });
    // Sem fonte nenhuma, a pessoa sai do mapa.
    expect(
      comBuscaDoAgente(com, linhas(com), "ana", { pergunta: "x", qualquerFonte: false, sites: [] }).inject?.web,
    ).toEqual({ bia: livre() });
  });

  it("quem sai da fase sai da busca", () => {
    const s = spec({ inject: comQuem({ ana: livre("x"), bia: livre() }) });
    expect(semBuscaDe(s, "bia").inject?.web).toEqual({ ana: livre("x") });
    expect(semBuscaDe(semBuscaDe(s, "bia"), "ana").inject?.web).toBeNull();
    const foraDaFase = toggleSeatRow(s, linhas(s), "ana");
    expect(foraDaFase.participants).toEqual(["bia"]);
    expect(foraDaFase.inject?.web).toEqual({ bia: livre() });
  });

  it("no arquivo o mapa é a lista de quem busca: só o slug, a pergunta, ou pergunta, sites e qualquer_fonte", () => {
    const mapa = {
      ana: livre("preços"),
      bia: livre(),
      cid: { pergunta: "", qualquerFonte: false, sites: ["bcb.gov.br"] },
      dan: { pergunta: "x", qualquerFonte: true, sites: ["bcb.gov.br"] },
    };
    const itens = paraOArquivo(mapa);
    expect(itens).toEqual([
      { ana: "preços" },
      "bia",
      { cid: { pergunta: "", sites: ["bcb.gov.br"] } },
      { dan: { pergunta: "x", sites: ["bcb.gov.br"], qualquer_fonte: true } },
    ]);
    expect(doArquivo(itens)).toEqual(mapa);
    // A forma de objeto sem sites e sem a chave é qualquer fonte pública.
    expect(doArquivo([{ eva: { pergunta: "y" } }])).toEqual({ eva: livre("y") });
  });
});

describe("BuscaNaWebToggle", () => {
  it("mostra o título, sem a frase do estado do motor, e alterna", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<BuscaNaWebToggle checked={false} onCheckedChange={onChange} />);
    expect(screen.getByText("Buscar na web")).toBeInTheDocument();
    expect(screen.queryByText(/O motor ainda não busca/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("switch", { name: /Buscar na web/ }));
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

/* O globo da linha de "Quem participa" (desde 21/10): botão de ícone com tooltip,
   ao lado do da tarefa, só em quem participa; abre o popup com as fontes em checkboxes
   (qualquer fonte pública, marcada por padrão, e os sites do squad) e a pergunta. Sem
   interruptor: desmarcar todas as fontes tira a pessoa da busca. */
describe("a busca de cada pessoa em Quem participa", () => {
  const montar = (s: PhaseSpec, sites: string[] = ["bcb.gov.br", "anbima.com.br"]) => {
    const onChangeSpec = vi.fn();
    render(
      <PhaseSeats phaseId="1" spec={s} roles={ROLES} occupants={OCCUPANTS} sites={sites} onChangeSpec={onChangeSpec} />,
    );
    return onChangeSpec;
  };

  it("cada participante tem o botão da tarefa e o da busca, só ícone, com o nome no acessível", () => {
    montar(spec({ participants: ["ana"] }));
    expect(screen.getByRole("button", { name: "Definir tarefa de Ana" })).toHaveTextContent("");
    expect(screen.getByRole("button", { name: "Definir busca na web de Ana" })).toBeInTheDocument();
    // Bia está fora da fase: sem botões.
    expect(screen.queryByRole("button", { name: /de Bia$/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Definir condução de Orquestrador" })).toBeInTheDocument();
  });

  it("quem busca tem o botão como 'Busca na web'", () => {
    montar(spec({ inject: comQuem({ ana: livre() }) }));
    expect(screen.getByRole("button", { name: "Busca na web de Ana" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Definir busca na web de Bia" })).toBeInTheDocument();
  });

  it("o popup abre com qualquer fonte pública marcada e os sites do squad, e grava no Salvar", async () => {
    const user = userEvent.setup();
    const s = spec({});
    const onChangeSpec = montar(s);
    await user.click(screen.getByRole("button", { name: "Definir busca na web de Ana" }));
    const popup = await screen.findByRole("dialog", { name: "O que Ana busca nesta fase" });
    expect(within(popup).queryByRole("switch")).not.toBeInTheDocument();
    expect(within(popup).getByRole("checkbox", { name: "Qualquer fonte pública" })).toBeChecked();
    const bcb = within(popup).getByRole("checkbox", { name: "bcb.gov.br" });
    expect(bcb).not.toBeChecked();
    expect(within(popup).getByRole("checkbox", { name: "anbima.com.br" })).not.toBeChecked();
    await user.click(bcb);
    await user.type(within(popup).getByRole("textbox", { name: "Pergunta de busca de Ana" }), "preços dos concorrentes");
    expect(onChangeSpec).not.toHaveBeenCalled();
    await user.click(within(popup).getByRole("button", { name: "Salvar" }));
    expect(onChangeSpec).toHaveBeenCalledTimes(1);
    expect(onChangeSpec.mock.calls[0][0](s).inject?.web).toEqual({
      ana: { pergunta: "preços dos concorrentes", qualquerFonte: true, sites: ["bcb.gov.br"] },
    });
  });

  it("só os sites marcados, sem qualquer fonte pública, grava o recorte", async () => {
    const user = userEvent.setup();
    const s = spec({});
    const onChangeSpec = montar(s);
    await user.click(screen.getByRole("button", { name: "Definir busca na web de Ana" }));
    const popup = await screen.findByRole("dialog", { name: "O que Ana busca nesta fase" });
    await user.click(within(popup).getByRole("checkbox", { name: "Qualquer fonte pública" }));
    await user.click(within(popup).getByRole("checkbox", { name: "anbima.com.br" }));
    await user.click(within(popup).getByRole("button", { name: "Salvar" }));
    expect(onChangeSpec.mock.calls[0][0](s).inject?.web).toEqual({
      ana: { pergunta: "", qualquerFonte: false, sites: ["anbima.com.br"] },
    });
  });

  it("desmarcar todas as fontes avisa e, salvo, tira a pessoa da busca", async () => {
    const user = userEvent.setup();
    const s = comBuscaNaWeb(spec({}), true);
    const onChangeSpec = montar(s);
    await user.click(screen.getByRole("button", { name: "Busca na web de Bia" }));
    const popup = await screen.findByRole("dialog", { name: "O que Bia busca nesta fase" });
    await user.click(within(popup).getByRole("checkbox", { name: "Qualquer fonte pública" }));
    expect(within(popup).getByText("Sem nenhuma fonte marcada, Bia não busca na web nesta fase.")).toBeInTheDocument();
    expect(within(popup).getByRole("textbox", { name: "Pergunta de busca de Bia" })).toBeDisabled();
    await user.click(within(popup).getByRole("button", { name: "Salvar" }));
    expect(onChangeSpec.mock.calls[0][0](s).inject?.web).toEqual({ ana: livre() });
  });

  it("sem sites no squad, a única fonte é qualquer fonte pública", async () => {
    const user = userEvent.setup();
    montar(comBuscaNaWeb(spec({}), true), []);
    await user.click(screen.getByRole("button", { name: "Busca na web de Ana" }));
    const popup = await screen.findByRole("dialog", { name: "O que Ana busca nesta fase" });
    expect(within(popup).getAllByRole("checkbox")).toHaveLength(1);
    expect(within(popup).getByRole("checkbox", { name: "Qualquer fonte pública" })).toBeChecked();
  });

  it("o orquestrador guarda a coluna do globo, e o botão da condução fica na da tarefa", () => {
    montar(spec({}));
    const linha = screen.getByRole("button", { name: "Definir condução de Orquestrador" }).closest("li")!;
    expect(linha.querySelector('span[aria-hidden="true"].size-7')).not.toBeNull();
  });

  /* 23/10: um site fora da lista do squad entra pelo próprio popup, e vale só para a
     pessoa nesta fase; o que ela já marcou fora da lista aparece marcado. */
  it("o popup acrescenta um site que o squad não lista, e mostra o que já estava marcado", async () => {
    const user = userEvent.setup();
    const s = spec({ inject: comQuem({ ana: { pergunta: "", qualquerFonte: true, sites: ["susep.gov.br"] } }) });
    const onChangeSpec = montar(s);
    await user.click(screen.getByRole("button", { name: "Busca na web de Ana" }));
    const popup = await screen.findByRole("dialog", { name: "O que Ana busca nesta fase" });
    expect(within(popup).getByRole("checkbox", { name: "susep.gov.br" })).toBeChecked();
    await user.type(within(popup).getByRole("textbox", { name: "Outro site para Ana" }), "cnseg.org.br");
    await user.click(within(popup).getByRole("button", { name: "Adicionar site" }));
    expect(within(popup).getByRole("checkbox", { name: "cnseg.org.br" })).toBeChecked();
    await user.click(within(popup).getByRole("button", { name: "Salvar" }));
    expect(onChangeSpec.mock.calls[0][0](s).inject?.web).toEqual({
      ana: { pergunta: "", qualquerFonte: true, sites: ["susep.gov.br", "cnseg.org.br"] },
    });
  });
});

/* O Workflows aberto para um cliente (a cópia do cliente, 23/10): os popups da tarefa e
   da busca de cada pessoa trazem o "Voltar ao original", com o que o squad do acervo
   define naquela fase. Fora do contexto do cliente o botão não existe. */
describe("Voltar ao original em Quem participa", () => {
  const montar = (s: PhaseSpec, specOriginal?: PhaseSpec | null) => {
    const onChangeSpec = vi.fn();
    render(
      <PhaseSeats
        phaseId="1"
        spec={s}
        roles={ROLES}
        occupants={OCCUPANTS}
        specOriginal={specOriginal}
        onChangeSpec={onChangeSpec}
      />,
    );
    return onChangeSpec;
  };

  it("sem o original, os popups não têm o botão", async () => {
    const user = userEvent.setup();
    montar(spec({ participants: ["ana"] }));
    await user.click(screen.getByRole("button", { name: "Definir tarefa de Ana" }));
    expect(within(await screen.findByRole("dialog")).queryByRole("button", { name: "Voltar ao original" })).toBeNull();
  });

  it("a tarefa volta à do acervo, e só grava no Salvar", async () => {
    const user = userEvent.setup();
    const s = spec({ participants: ["ana"], tasks: { ana: "Fale só do Bradesco." } });
    const onChangeSpec = montar(s, spec({ participants: ["ana"], tasks: { ana: "Leia o setor." } }));
    await user.click(screen.getByRole("button", { name: "Tarefa específica de Ana" }));
    const popup = within(await screen.findByRole("dialog"));
    await user.click(popup.getByRole("button", { name: "Voltar ao original" }));
    expect(popup.getByRole("textbox", { name: "Tarefa de Ana" })).toHaveValue("Leia o setor.");
    expect(popup.getByRole("button", { name: "Voltar ao original" })).toBeDisabled();
    expect(onChangeSpec).not.toHaveBeenCalled();
    await user.click(popup.getByRole("button", { name: "Salvar" }));
    expect(onChangeSpec.mock.calls[0][0](s).tasks).toEqual({ ana: "Leia o setor." });
  });

  it("a busca volta à do acervo, inclusive a que não busca", async () => {
    const user = userEvent.setup();
    const s = spec({ participants: ["ana"], inject: comQuem({ ana: livre("preços") }) });
    const onChangeSpec = montar(s, spec({ participants: ["ana"] }));
    await user.click(screen.getByRole("button", { name: "Busca na web de Ana" }));
    const popup = within(await screen.findByRole("dialog", { name: "O que Ana busca nesta fase" }));
    await user.click(popup.getByRole("button", { name: "Voltar ao original" }));
    expect(popup.getByRole("checkbox", { name: "Qualquer fonte pública" })).not.toBeChecked();
    await user.click(popup.getByRole("button", { name: "Salvar" }));
    expect(onChangeSpec.mock.calls[0][0](s).inject?.web).toBeNull();
  });
});
