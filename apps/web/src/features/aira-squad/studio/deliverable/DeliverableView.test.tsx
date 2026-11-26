/**
 * A vista Entregável (10/09, noite): o documento real com as abas do squad,
 * e a estrutura ao lado, onde se renomeia, tira, escolhe e move. Toda edição
 * grava as abas E a lista plana no squad.
 */

import { useState } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { loadModulosCorpus } from "../lib/modulos";
import { loadStudioCorpus } from "../lib/studio-fixture";
import type { StudioSquad } from "../lib/studio-types";
import { DeliverableView } from "./DeliverableView";

/* Os templates do banco (22/10): `null` = a lista não chegou, e nada é bloqueado. O caso
   do template fora do banco troca o valor. */
const banco = vi.hoisted(() => ({ paths: null as ReadonlySet<string> | null }));
vi.mock("../lib/use-templates-do-banco", () => ({ useTemplatesDoBanco: () => banco.paths }));
/* A prévia dos componentes desenha os módulos com fonte, e o SourceChip daqui lê a
   fatia pela rota v4, com o token e o tenant da sessão. */
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

const corpus = loadModulosCorpus();
const studio = loadStudioCorpus();
const crise = studio.squads.find((s) => s.recipeSlug === "crisis-committee")!;
const processo = studio.recipes.find((r) => r.slug === "crisis-committee")!;

let ultimo: StudioSquad;

type Extras = { onSalvar?: () => Promise<boolean>; componentesDoBanco?: ReadonlySet<string> | null };

function Harness({ inicial, onSalvar, componentesDoBanco }: { inicial: StudioSquad } & Extras) {
  const [squad, setSquad] = useState(inicial);
  ultimo = squad;
  return (
    <DeliverableView
      squad={squad}
      recipe={processo}
      agents={studio.agents}
      corpus={corpus}
      onChangeSquad={(f) => setSquad((s) => f(s))}
      onSalvar={onSalvar}
      componentesDoBanco={componentesDoBanco}
    />
  );
}

const semEscolha: StudioSquad = { ...crise, deliverableModules: undefined, deliverableTabs: undefined };
const abrir = (squad: StudioSquad = semEscolha, extras: Extras = {}) =>
  render(<Harness inicial={squad} {...extras} />);

const estrutura = () => screen.getByRole("complementary", { name: "Estrutura do entregável" });

/** A coluna da biblioteca entra fechada (16/09): abre antes de navegar por ela. O
    chevron é procurado DENTRO da coluna: desde 18/09 ele diz só "Expandir", o mesmo
    nome dos blocos de prompt da ficha do componente. */
const abrirColuna = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(
    within(screen.getByRole("complementary", { name: /^Grupos de/ })).getByRole("button", { name: "Expandir" }),
  );

describe("DeliverableView", () => {
  it("abre no template em uso, com o documento do squad e a estrutura ao lado", () => {
    abrir();
    // O editor é o detalhe do template em uso.
    expect(screen.getByRole("heading", { name: "Mapa de impactos" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Usar neste squad" })).not.toBeInTheDocument();
    // As abas do documento são as do layout da crise (fora as duas seções do cabeçalho).
    const secoes = ["Estrutura", "Componentes"];
    const tabs = screen.getAllByRole("tab").map((t) => t.textContent).filter((t) => !secoes.includes(t ?? ""));
    expect(tabs).toEqual(["Recomendação", "Mapa de impactos", "Processo"]);
    // A estrutura lista o cabeçalho e as três abas, herdadas.
    const lateral = estrutura();
    expect(within(lateral).getByRole("region", { name: "Aba Mapa de impactos" })).toBeInTheDocument();
    // O documento tem o bloco da recomendação, nomeado pelo módulo.
    expect(screen.getByRole("region", { name: corpus.modulos["recomendacao-estrategica"].nome })).toBeInTheDocument();
  });

  it("tirar um componente grava as abas e a lista plana, e ele volta a Disponíveis", async () => {
    const user = userEvent.setup();
    abrir();
    const mapa = within(estrutura()).getByRole("region", { name: "Aba Mapa de impactos" });
    await user.click(within(mapa).getByRole("button", { name: `Tirar ${corpus.modulos["leitura-transversal"].nome}` }));
    expect(ultimo.deliverableTabs!.find((a) => a.value === "mapa")!.modulos).toEqual([
      "mapa-de-impactos",
      "deliberacao-por-especialista",
    ]);
    expect(ultimo.deliverableModules).not.toContain("leitura-transversal");
    expect(ultimo.deliverableModules![0]).toBe("cabecalho-da-crise");
    // E está nos Disponíveis desta aba.
    await user.click(within(mapa).getByRole("button", { name: "Adicionar componente" }));
    // Dentro do popover: a biblioteca à esquerda também lista o componente.
    const popover = await screen.findByRole("dialog");
    await user.click(within(popover).getByRole("button", { name: new RegExp(corpus.modulos["leitura-transversal"].nome) }));
    expect(ultimo.deliverableTabs!.find((a) => a.value === "mapa")!.modulos).toContain("leitura-transversal");
  });

  it("renomear a aba pelo botão da linha grava o rótulo, e o documento acompanha", async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(within(estrutura()).getByRole("button", { name: "Renomear a aba Processo" }));
    const campo = screen.getByRole("textbox", { name: "Nome da aba" });
    await user.clear(campo);
    await user.type(campo, "Bastidores{Enter}");
    expect(ultimo.deliverableTabs!.map((a) => a.label)).toEqual(["Recomendação", "Mapa de impactos", "Bastidores"]);
    expect(screen.getByRole("tab", { name: "Bastidores" })).toBeInTheDocument();
  });

  it("adicionar aba cria uma vazia com o nome aberto; excluir uma com componentes pergunta antes", async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(within(estrutura()).getByRole("button", { name: "Adicionar aba" }));
    expect(screen.getByRole("textbox", { name: "Nome da aba" })).toHaveValue("Nova aba");
    await user.keyboard("{Escape}");
    expect(ultimo.deliverableTabs).toHaveLength(4);
    expect(ultimo.deliverableTabs![3].modulos).toEqual([]);

    await user.click(within(estrutura()).getByRole("button", { name: "Excluir a aba Mapa de impactos" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent("Excluir a aba Mapa de impactos?");
    await user.click(screen.getByRole("button", { name: "Excluir aba" }));
    expect(ultimo.deliverableTabs!.map((a) => a.value)).toEqual(["recomendacao", "contexto", "nova-aba"]);
    expect(ultimo.deliverableModules).not.toContain("mapa-de-impactos");
  });

  /* Mover é arrastar e soltar (26/10): a linha do componente se arrasta; soltar sobre a
     aba põe no fim dela, sobre um componente põe antes dele. O botão de mover saiu. */
  it("arrastar o componente para outra aba o leva para o fim dela", () => {
    abrir();
    const lateral = estrutura();
    const linha = within(lateral).getByRole("button", { name: corpus.modulos["percurso-da-crise"].nome }).closest("li")!;
    const recomendacao = within(lateral).getByRole("region", { name: "Aba Recomendação" });

    fireEvent.dragStart(linha);
    fireEvent.dragOver(recomendacao);
    fireEvent.drop(recomendacao);

    expect(ultimo.deliverableTabs![0].modulos).toEqual(["recomendacao-estrategica", "percurso-da-crise"]);
    expect(ultimo.deliverableTabs![2].modulos).toEqual(["enquadramento-da-crise"]);
    expect(within(lateral).queryByRole("button", { name: /^Mover / })).not.toBeInTheDocument();
  });

  it("soltar sobre um componente o põe antes dele", () => {
    abrir();
    const lateral = estrutura();
    const linha = within(lateral).getByRole("button", { name: corpus.modulos["percurso-da-crise"].nome }).closest("li")!;
    const alvo = within(lateral).getByRole("button", { name: corpus.modulos["recomendacao-estrategica"].nome }).closest("li")!;

    fireEvent.dragStart(linha);
    fireEvent.dragOver(alvo);
    fireEvent.drop(alvo);

    expect(ultimo.deliverableTabs![0].modulos).toEqual(["percurso-da-crise", "recomendacao-estrategica"]);
  });

  it("a coluna da esquerda entra recolhida num rail e abre pelo chevron", async () => {
    const user = userEvent.setup();
    abrir();
    const arvore = screen.getByRole("complementary", { name: "Grupos de estruturas" });
    expect(within(arvore).queryByRole("button", { name: /^Compostas/ })).not.toBeInTheDocument();
    await user.click(within(arvore).getByRole("button", { name: "Expandir" }));
    expect(within(arvore).getByRole("button", { name: /^Compostas/ })).toBeInTheDocument();
    await user.click(within(arvore).getByRole("button", { name: "Recolher" }));
    expect(within(arvore).queryByRole("button", { name: /^Compostas/ })).not.toBeInTheDocument();
  });

  it("sem estrutura, abre na grade com o aviso e sem a coluna da estrutura", () => {
    render(
      <DeliverableView
        squad={crise}
        recipe={{ ...processo, readoutTemplate: null }}
        agents={studio.agents}
        corpus={corpus}
        onChangeSquad={() => {}}
      />,
    );
    expect(screen.getByText(/Sem estrutura, o entregável sai como os documentos das fases/)).toBeInTheDocument();
    // Os cards (fora da coluna da esquerda, que também lista os nomes).
    const cards = screen
      .getAllByRole("button", { name: /^(Mapa de oportunidades|Mural de ideias)/ })
      .filter((b) => !b.closest("aside"));
    expect(cards).toHaveLength(2);
    // A seção se chama Estrutura desde 26/10: o que não existe é o painel.
    expect(screen.queryByRole("complementary", { name: "Estrutura do entregável" })).not.toBeInTheDocument();
  });

  /* A biblioteca (10/09, noite): estruturas pelo nome genérico, com "em uso" na
     do squad. Desde 05/11 ela não troca a estrutura do squad: o "Usar neste
     squad" saiu. */
  it("a coluna lista as estruturas em acordeões, a grade em cards, e a de outro squad só se lê", async () => {
    const user = userEvent.setup();
    abrir();
    await abrirColuna(user);
    const arvore = screen.getByRole("complementary", { name: "Grupos de estruturas" });
    // A linha da `ArtifactTree`: a contagem e o "em uso" ficam ao lado do botão do nome.
    const linha = (nome: RegExp) => within(arvore).getByRole("button", { name: nome }).parentElement!;
    // 13 templates; só os 4 com layout na fixture enxuta (27/10) são compostos.
    expect(linha(/^Compostas/)).toHaveTextContent("4");
    expect(linha(/^Fechadas/)).toHaveTextContent("9");
    expect(linha(/Mapa de impactos/)).toHaveTextContent("em uso");
    // Clicar na pasta recolhe e filtra a grade, como o modo em Métodos.
    await user.click(within(arvore).getByRole("button", { name: /^Fechadas/ }));
    expect(within(arvore).queryByRole("button", { name: /Decisão deliberada/ })).not.toBeInTheDocument();
    const cards = () => screen.queryAllByRole("button").filter((b) => !b.closest("aside"));
    expect(cards().find((b) => b.getAttribute("aria-label") === "Decisão deliberada")).toHaveTextContent("Estrutura fechada");
    expect(cards().find((b) => b.getAttribute("aria-label") === "Mural de ideias")).toBeUndefined();
    // O primeiro passo da trilha ("13 estruturas / 9 fechadas"), na linha do
    // conteúdo desde 18/09, volta a todas.
    expect(screen.getByText("9 fechadas")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "13 estruturas" }));
    expect(screen.getByRole("button", { name: "Mapa de impactos, em uso" })).toBeInTheDocument();

    await user.click(cards().find((b) => b.getAttribute("aria-label") === "Mural de ideias")!);
    expect(screen.getByRole("heading", { name: "Mural de ideias" })).toBeInTheDocument();
    // Sem linha de volta (a coluna já lista toda estrutura); a de outro squad é só leitura.
    expect(screen.queryByText("Use este template neste squad para editar a estrutura.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Usar neste squad" })).not.toBeInTheDocument();
    expect(within(estrutura()).queryByRole("button", { name: "Adicionar aba" })).not.toBeInTheDocument();
  });

  /* 02/11: a coluna e a grade listam o que o banco tem (`GET /squad/v1/templates`); o
     template que ele não tem nem aparece, porque usá-lo seria um 422 no PUT e uma sessão
     sem entregável. A trilha conta os do banco. */
  it("a biblioteca lista só as estruturas que o banco tem", async () => {
    const IDEACAO = "library/visual-artifacts/readout-ideation-workshop.html";
    banco.paths = new Set([processo.readoutTemplate!, IDEACAO]);
    try {
      const user = userEvent.setup();
      abrir();
      await abrirColuna(user);
      const arvore = screen.getByRole("complementary", { name: "Grupos de estruturas" });

      expect(within(arvore).getByRole("button", { name: /Mural de ideias/ })).toBeInTheDocument();
      expect(within(arvore).queryByRole("button", { name: /Decisão deliberada/ })).not.toBeInTheDocument();
      expect(within(arvore).queryByRole("button", { name: /Consulta com fonte/ })).not.toBeInTheDocument();
      await user.click(within(arvore).getByRole("button", { name: /^Compostas/ }));
      expect(screen.getByRole("button", { name: "2 estruturas" })).toBeInTheDocument();
    } finally {
      banco.paths = null;
    }
  });

  /* O template EM USO que o banco não tem continua na coluna: o squad vê o que tem, e o
     PUT diz o motivo se ele tentar salvar. */
  it("a estrutura em uso fora do banco continua na coluna, marcada em uso", async () => {
    banco.paths = new Set(["library/visual-artifacts/readout-ideation-workshop.html"]);
    try {
      const user = userEvent.setup();
      abrir();
      await abrirColuna(user);
      const arvore = screen.getByRole("complementary", { name: "Grupos de estruturas" });

      expect(within(arvore).getByRole("button", { name: /Mapa de impactos/ }).parentElement!).toHaveTextContent("em uso");
      expect(within(arvore).getByRole("button", { name: /Mural de ideias/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "2 estruturas" })).toBeInTheDocument();
    } finally {
      banco.paths = null;
    }
  });

  /* Até 05/11 a linha tinha o ⋮ com "Usar neste squad", e a ficha o botão, com a
     pergunta "Substituir a estrutura pela de…?" quando havia estrutura. Saíram os três. */
  it("a biblioteca não troca a estrutura do squad: sem ⋮ na linha, sem botão na ficha", async () => {
    const user = userEvent.setup();
    abrir({ ...crise, deliverableTabs: [{ value: "so", label: "Só uma", modulos: ["mapa-de-impactos"] }] });
    await abrirColuna(user);
    const arvore = screen.getByRole("complementary", { name: "Grupos de estruturas" });
    const linha = within(arvore).getByRole("button", { name: /Mural de ideias/ }).parentElement!;
    expect(within(linha).queryByRole("button", { name: "Mais opções" })).not.toBeInTheDocument();
    await user.click(within(arvore).getByRole("button", { name: /Conceitos 360/ }));
    expect(screen.getByRole("heading", { name: "Conceitos 360" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Usar neste squad" })).not.toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  /* O Salvar da aba (29/10): a estrutura vai ao banco daqui mesmo, pelo mesmo caminho do
     `Continuar` do bloco 4. É do template em uso: nos outros não há o que salvar. */
  it("Salvar estrutura fica no cabeçalho da estrutura em uso e chama o onSalvar; nas outras não há", async () => {
    const user = userEvent.setup();
    const onSalvar = vi.fn(async () => true);
    abrir(undefined, { onSalvar });
    await user.click(screen.getByRole("button", { name: "Salvar estrutura" }));
    expect(onSalvar).toHaveBeenCalledTimes(1);
    await abrirColuna(user);
    const arvore = screen.getByRole("complementary", { name: "Grupos de estruturas" });
    await user.click(within(arvore).getByRole("button", { name: /Mural de ideias/ }));
    expect(screen.getByRole("heading", { name: "Mural de ideias" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salvar estrutura" })).not.toBeInTheDocument();
  });

  it("sem onSalvar não há Salvar estrutura", () => {
    abrir();
    expect(screen.queryByRole("button", { name: "Salvar estrutura" })).not.toBeInTheDocument();
  });

  /* 29/10: só componente publicado no banco entra na Estrutura (o PUT recusa o resto).
     Com a lista do banco, o Adicionar componente não oferece o que ela não tem. */
  it("com a lista de componentes do banco, o Adicionar componente só oferece o que o banco tem", async () => {
    const user = userEvent.setup();
    const doTemplate = corpus.layouts["library/visual-artifacts/readout-crisis-committee.html"].modulos;
    abrir(undefined, { componentesDoBanco: new Set(doTemplate.filter((s) => s !== "leitura-transversal")) });
    const lateral = estrutura();
    const mapa = within(lateral).getByRole("region", { name: "Aba Mapa de impactos" });
    await user.click(within(mapa).getByRole("button", { name: `Tirar ${corpus.modulos["leitura-transversal"].nome}` }));
    const contexto = within(lateral).getByRole("region", { name: "Aba Processo" });
    await user.click(within(contexto).getByRole("button", { name: `Tirar ${corpus.modulos["percurso-da-crise"].nome}` }));
    await user.click(within(mapa).getByRole("button", { name: "Adicionar componente" }));
    const popover = await screen.findByRole("dialog");
    expect(within(popover).getByRole("button", { name: new RegExp(corpus.modulos["percurso-da-crise"].nome) })).toBeInTheDocument();
    expect(
      within(popover).queryByRole("button", { name: new RegExp(corpus.modulos["leitura-transversal"].nome) }),
    ).not.toBeInTheDocument();
  });

  /* 29/10: o squad lido do banco pode usar um template que o front não lista. Com a
     estrutura declarada nele (cabeçalho e abas), a Estrutura abre do mesmo jeito, pelo
     que o squad declarou, e o nome é o do arquivo. */
  it("squad cujo template o front não conhece abre a Estrutura pelo que o squad declarou", () => {
    abrir({
      ...crise,
      deliverableTemplate: "library/visual-artifacts/readout-x.html",
      deliverableCabecalho: "cabecalho-da-crise",
      deliverableTabs: [{ value: "so", label: "Só a recomendação", modulos: ["recomendacao-estrategica"] }],
      deliverableModules: ["cabecalho-da-crise", "recomendacao-estrategica"],
    });
    const lateral = estrutura();
    expect(within(lateral).getByRole("region", { name: "Aba Só a recomendação" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Só a recomendação" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "readout-x.html" })).toBeInTheDocument();
  });

  /* A frase de situação, com a dependência ("precisa de X junto"), saiu da
     ficha em 18/09 junto com o Adicionar ("apague o bloco"). */
  it("a ficha do componente é nome, prévia e prompts, sem a situação no squad (18/09)", async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(screen.getByRole("tab", { name: "Componentes" }));
    await user.hover(screen.getByRole("article", { name: corpus.modulos["mapa-de-impactos"].nome }));
    const ficha = screen.getByRole("complementary", { name: `Prévia de ${corpus.modulos["mapa-de-impactos"].nome}` });
    expect(within(ficha).getByRole("region", { name: "Prévia" })).toBeInTheDocument();
    expect(within(ficha).getByText("Prompts")).toBeInTheDocument();
    expect(within(ficha).queryByText(/junto\./)).not.toBeInTheDocument();
    expect(within(ficha).queryByText("Gerado por")).not.toBeInTheDocument();
    expect(within(ficha).queryByText("Comporta")).not.toBeInTheDocument();
  });

  it("a biblioteca de componentes filtra e busca, e a prévia não adiciona (18/09)", async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(screen.getByRole("tab", { name: "Componentes" }));
    await abrirColuna(user);
    const arvore = screen.getByRole("complementary", { name: "Grupos de componentes" });
    expect(screen.getByText(`${Object.keys(corpus.modulos).length} componentes`)).toBeInTheDocument();
    // A árvore filtra por template: só os do Mapa de impactos.
    await user.click(within(arvore).getByRole("button", { name: /Mapa de impactos/ }));
    expect(screen.queryByRole("button", { name: corpus.modulos["ideias-por-lente"].nome })).not.toBeInTheDocument();
    // A busca atravessa o filtro.
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    await user.type(screen.getByRole("searchbox", { name: "Buscar componente" }), "ideias por lente");
    /* O mouse no CARD leva a prévia à direita até ele. O bloco de situação com
       o "Adicionar ao entregável" saiu da ficha em 18/09 ("apague o bloco"):
       adicionar é pelo pé de cada aba da Estrutura do template em uso. */
    await user.hover(screen.getByRole("article", { name: corpus.modulos["ideias-por-lente"].nome }));
    expect(
      screen.getByRole("complementary", { name: `Prévia de ${corpus.modulos["ideias-por-lente"].nome}` }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/O elenco alcança este componente/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Adicionar ao entregável" })).not.toBeInTheDocument();
  });

  /* A PRÉVIA à direita da grade (2026-09-17, à noite): o painel mostra o bloco
     real do card sob o mouse; sem mouse fica o último visto, ao entrar o
     primeiro da lista, e quando o recorte tira o visto da lista volta ao
     primeiro dela. Some com a ficha aberta, que tem a prévia dela mesma. */
  it("na aba Componentes, a prévia à direita segue o card sob o mouse e o recorte", async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(screen.getByRole("tab", { name: "Componentes" }));
    const previa = () => screen.getByRole("complementary", { name: /^Prévia de / });
    const porNome = Object.values(corpus.modulos).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
    // Ao entrar, o primeiro da lista.
    expect(previa()).toHaveAccessibleName(`Prévia de ${porNome[0].nome}`);

    // O card sob o mouse; e sem mouse fica o último visto.
    const lente = corpus.modulos["ideias-por-lente"].nome;
    await user.hover(screen.getByRole("article", { name: lente }));
    expect(previa()).toHaveAccessibleName(`Prévia de ${lente}`);
    expect(screen.getByRole("article", { name: lente })).toHaveAttribute("aria-current", "true");
    await user.unhover(screen.getByRole("article", { name: lente }));
    expect(previa()).toHaveAccessibleName(`Prévia de ${lente}`);
    // O clique no card não abre nada: a grade e a prévia ficam como estão.
    await user.click(screen.getByRole("article", { name: lente }));
    expect(screen.getByRole("article", { name: lente })).toBeInTheDocument();
    expect(previa()).toHaveAccessibleName(`Prévia de ${lente}`);

    // O recorte tira o visto da lista: a prévia volta ao primeiro do recorte.
    await abrirColuna(user);
    const grupos = screen.getByRole("complementary", { name: "Grupos de componentes" });
    await user.click(within(grupos).getByRole("button", { name: /Mapa de impactos/ }));
    const doTemplate = corpus.layouts["library/visual-artifacts/readout-crisis-committee.html"].modulos;
    expect(doTemplate).not.toContain("ideias-por-lente");
    const primeiroDoRecorte = porNome.find((m) => doTemplate.includes(m.slug))!;
    expect(previa()).toHaveAccessibleName(`Prévia de ${primeiroDoRecorte.nome}`);

  });

  /* A estrutura de outro template é só de leitura, mas continua sendo o painel
     de camadas do documento (usuário, 15/09: as linhas pareciam botões e não
     respondiam ao mouse): a linha é botão e leva à aba do bloco. */
  it("a estrutura só de leitura leva ao bloco: a linha abre a aba no documento, sem ações de edição", async () => {
    const user = userEvent.setup();
    abrir();
    await abrirColuna(user);
    const arvore = screen.getByRole("complementary", { name: "Grupos de estruturas" });
    await user.click(within(arvore).getByRole("button", { name: /Mapa de oportunidades/ }));
    const abas = corpus.layouts["library/visual-artifacts/readout-opportunity-committee.html"].abas!;
    const ultima = abas[abas.length - 1];
    const lateral = estrutura();
    expect(within(lateral).queryByRole("button", { name: /^Renomear a aba/ })).not.toBeInTheDocument();
    // A estrutura vem antes do documento, à esquerda dele.
    expect(
      lateral.compareDocumentPosition(screen.getByRole("tab", { name: ultima.rotulo })) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const ramo = within(lateral).getByRole("region", { name: `Aba ${ultima.rotulo}` });
    await user.click(within(ramo).getByRole("button", { name: corpus.modulos[ultima.modulos.flat()[0]].nome }));
    expect(screen.getByRole("tab", { name: ultima.rotulo })).toHaveAttribute("aria-selected", "true");
    expect(within(ramo).getByRole("button", { name: new RegExp(`^Aba.*${ultima.rotulo}`) })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });
});

describe("DeliverableView — dependências e quem alimenta (26/10)", () => {
  const nome = (slug: string) => corpus.modulos[slug].nome;

  it("tirar um componente de que outros dependem pergunta, nomeia os dependentes e tira todos", async () => {
    const user = userEvent.setup();
    abrir();
    const mapa = within(estrutura()).getByRole("region", { name: "Aba Mapa de impactos" });
    await user.click(within(mapa).getByRole("button", { name: `Tirar ${nome("deliberacao-por-especialista")}` }));

    const dialogo = await screen.findByRole("alertdialog");
    expect(dialogo).toHaveTextContent(`Tirar ${nome("deliberacao-por-especialista")}?`);
    expect(dialogo).toHaveTextContent(nome("mapa-de-impactos"));
    expect(dialogo).toHaveTextContent(nome("leitura-transversal"));
    // A recomendação requer o mapa, que requer a deliberação: sai junto, transitivo.
    expect(dialogo).toHaveTextContent(nome("recomendacao-estrategica"));
    await user.click(within(dialogo).getByRole("button", { name: "Tirar 4 componentes" }));

    expect(ultimo.deliverableTabs!.find((a) => a.value === "mapa")!.modulos).toEqual([]);
    expect(ultimo.deliverableTabs!.find((a) => a.value === "recomendacao")!.modulos).toEqual([]);
    expect(ultimo.deliverableModules).not.toContain("deliberacao-por-especialista");
    expect(ultimo.deliverableModules).not.toContain("mapa-de-impactos");
  });

  it("adicionar um componente traz antes dele o que ele requer e ainda não está no entregável", async () => {
    const user = userEvent.setup();
    abrir({
      ...crise,
      deliverableTabs: [
        { value: "recomendacao", label: "Recomendação", modulos: ["recomendacao-estrategica"] },
        { value: "mapa", label: "Mapa de impactos", modulos: [] },
      ],
      deliverableModules: ["cabecalho-da-crise", "recomendacao-estrategica"],
    });
    const mapa = within(estrutura()).getByRole("region", { name: "Aba Mapa de impactos" });
    await user.click(within(mapa).getByRole("button", { name: "Adicionar componente" }));
    const popover = await screen.findByRole("dialog");
    await user.click(within(popover).getByRole("button", { name: new RegExp(nome("mapa-de-impactos")) }));

    expect(ultimo.deliverableTabs!.find((a) => a.value === "mapa")!.modulos).toEqual([
      "deliberacao-por-especialista",
      "mapa-de-impactos",
    ]);
  });

  it("cada componente disponível diz qual fase o alimenta, ou que nenhuma alimenta", async () => {
    const user = userEvent.setup();
    abrir();
    const mapa = within(estrutura()).getByRole("region", { name: "Aba Mapa de impactos" });
    await user.click(within(mapa).getByRole("button", { name: `Tirar ${nome("leitura-transversal")}` }));
    await user.click(within(mapa).getByRole("button", { name: "Adicionar componente" }));
    const popover = await screen.findByRole("dialog");
    const item = within(popover).getByRole("button", { name: new RegExp(nome("leitura-transversal")) });
    // O processo da crise nomeia seções, não componentes: nenhuma fase alimenta pelo slug.
    expect(item).toHaveTextContent("Nenhuma fase alimenta");
  });
});

import { textoDaFaseQueAlimenta } from "./DeliverableStructure";

describe("textoDaFaseQueAlimenta", () => {
  it("concorda em número com as fases", () => {
    expect(textoDaFaseQueAlimenta([])).toBe("Nenhuma fase alimenta");
    expect(textoDaFaseQueAlimenta(["Priorizar"])).toBe("Alimentado pela fase Priorizar");
    expect(textoDaFaseQueAlimenta(["Priorizar", "Fechar"])).toBe("Alimentado pelas fases Priorizar e Fechar");
  });
});
