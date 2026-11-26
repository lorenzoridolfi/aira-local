/**
 * PlanContent — o plano do squad, sobre a fixture real.
 *
 * Era `PlanView.test.tsx`, quando o plano tinha rota própria. Desde 2026-09-04
 * ele é a vista Plano do compor e este arquivo pina o CONTEÚDO, com o estado
 * vindo do store por um harness — que é o que o compor faz com o rascunho.
 *
 * O que se pina:
 *  - a ORDEM dos cinco blocos, que é a resposta da §6.5 e a razão de a tela
 *    existir (a tela antiga mostrava a ordem em que o arquivo guarda);
 *  - a primeira pergunta é a de /new quando o squad chega sem decisão, e o
 *    rótulo curto quando chega com ela;
 *  - a decisão escreve o elo E o texto que o motor lê, pelo mesmo ciclo do
 *    formulário do compor;
 *  - o contexto se edita no bloco 1, e grava a mesma chave que a aba Code mostra;
 *  - o entregável é o bloco 4, e a escolha grava `deliverableModules`;
 *  - o HITL pergunta se há interação humana na fase, e só com sim abre os
 *    quatro graus do PRD §4.4;
 *  - as regras da mesa (a postura) estão no bloco 2, e a condução do
 *    orquestrador é uma linha de "Quem participa" da fase; os direitos de
 *    desvio não estão em lugar nenhum (sem leitor);
 *  - a verificação ligada sem rubrica não é "sem verificação";
 *  - o plano ANDA: cada bloco tem o pé que leva ao seguinte, e a proposta
 *    aplicada leva sozinha.
 */

import { useRef, useState } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";

import { loadModulosCorpus } from "../lib/modulos";
import { loadStudioCorpus } from "../lib/studio-fixture";
import {
  StudioProvider,
  recipeBySlug,
  squadBySlug,
  useStudioStore,
  type StudioState,
} from "../lib/studio-store";
import { paraComVoce, participationOf } from "../compose/phase-run-mode";
import { OBRIGATORIA_HINT } from "../compose/sections/HumanInteractionChoice";

/* O checkbox da obrigatória fica atrás da chave do seletor Manual/Auto (desligada
   na V1 de 16/10). Aqui ela vem ligada, para o teste cobrir a mecânica do cartão. */
vi.mock("@/lib/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/env")>()),
  RUN_MODE_TOGGLE_ENABLED: true,
}));
import { sugestoesDeValidacao, textoDaSugestao } from "../lib/validacao-humana";
import { DECISION_QUESTION } from "../create/decision-question";
import { scrollToPlanBlock } from "./plan-nav";
import { PlanContent } from "./PlanContent";
import type { ProporSquad, SquadProposal } from "./proposal";

/* `scrollToPlanBlock` mede o slide e escreve o `scrollLeft` da faixa — no
   jsdom não há layout, e todo `getBoundingClientRect` devolve zero. O que se
   pina aqui é a DECISÃO da tela, que é para qual bloco ela manda e quando; o
   como rolar é do `plan-nav`, e tem teste próprio. */
vi.mock("./plan-nav", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./plan-nav")>()),
  scrollToPlanBlock: vi.fn(),
}));
const rolouPara = vi.mocked(scrollToPlanBlock);
import { pecasTocadas } from "./propostos";
import type { StudioAgent, StudioRecipe, StudioSquad } from "../lib/studio-types";

/* Os avisos do Sugerir squad são toasts: o teste lê o que a tela pediu para dizer. */
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    message: vi.fn(),
  }),
  Toaster: () => null,
}));

const corpus = loadStudioCorpus();
/* A `validacao-humana:` do card vive no acervo da v4, e a fixture enxuta (27/10) não a
   traz: o teste da sugestão a declara nos dois métodos que o pesquisador de design e o
   especialista de setor carregam na fase 2 do comitê. */
const PEDE_O_USUARIO = { grau: "sugerida" as const, motivo: "só o usuário diz quem é o alvo" };
const metodosComValidacao = corpus.methods.map((m) =>
  m.slug === "target-group" || m.slug === "actors-map" ? { ...m, humanValidation: PEDE_O_USUARIO } : m,
);
/* Os componentes do entregável: é por eles que a Estrutura e os blocos do
   documento do bloco 4 se nomeiam. */
const modulos = loadModulosCorpus().modulos;
/* O comitê de crise é o caso do wireframe: três fases, a do meio em paralelo. */
const alvo = corpus.squads.find((s) => s.recipeSlug === "crisis-committee") ?? corpus.squads[0];

let ultimo: StudioState | null = null;

/** O plano com o estado do STORE — o papel que o rascunho do compor faz na tela real. */
/* O squad em branco de "Montar do zero": os mesmos objetos que
   `useCreateSquad` monta, com receita própria e vazia. */
const RECEITA_VAZIA: StudioRecipe = {
  slug: "squad-novo-receita",
  name: "",
  backbone: "",
  readoutTemplate: null,
  roles: [],
  phases: [],
};
const EM_BRANCO: StudioSquad = {
  slug: "squad-novo",
  name: "",
  recipeSlug: RECEITA_VAZIA.slug,
  description: "",
  language: "pt-BR",
  orchestratorTitle: "Orquestrador",
  orchestratorType: null,
  lifecycle: "draft",
  origin: "panel",
  synthesizerAgent: null,
  qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
  context: "",
  posture: [],
  rationale: {},
  members: [],
};

function Harness({
  slug,
  onOpenMethods,
  decisaoInicial,
  onAddPhase,
  onSwitchRecipe,
  onEscolherFase,
  propor,
  emBranco = false,
  inicial,
}: {
  slug: string;
  onOpenMethods: () => void;
  decisaoInicial?: string;
  onAddPhase: () => void;
  onSwitchRecipe: (slug: string) => void;
  /** O aviso de troca de fase — na tela real é o compor que o escuta, para o
      galho do Processo na trilha acender a mesma fase da fila. */
  onEscolherFase: (phaseId: string | null) => void;
  propor?: ProporSquad;
  /** Cria o squad em branco no store antes do primeiro render, como
      "Montar do zero" faz — síncrono, no padrão do próprio `useStudioDraft`. */
  emBranco?: boolean;
  /** Outro squad criado do mesmo jeito, com o processo que o teste quiser. */
  inicial?: { squad: StudioSquad; recipe: StudioRecipe };
}) {
  const { state, dispatch } = useStudioStore();
  const criado = useRef(false);
  /* A loja daqui nasce sem agentes nem métodos (a v4 os traz por `agents/loaded` e
     `methods/loaded`): sem rede no teste, a fixture entra pelas mesmas ações, uma vez,
     antes do primeiro render que os lê. */
  const semeado = useRef(false);
  if (!semeado.current) {
    semeado.current = true;
    if (state.agents.length === 0) dispatch({ type: "agents/loaded", agents: corpus.agents });
    if (state.methods.length === 0) dispatch({ type: "methods/loaded", methods: metodosComValidacao });
  }
  const novo = inicial ?? (emBranco ? { squad: EM_BRANCO, recipe: RECEITA_VAZIA } : null);
  if (novo && !criado.current && !squadBySlug(state, novo.squad.slug)) {
    criado.current = true;
    dispatch({ type: "squad/create", squad: novo.squad, recipe: novo.recipe });
  }
  ultimo = state;
  const squad = squadBySlug(state, slug);
  const recipe = squad ? recipeBySlug(state, squad.recipeSlug) : null;
  /* O selo, como o rascunho o mantém: `aplicar` liga, e cada escrita apaga o
     das peças que tocou (o mesmo `pecasTocadas` do reducer). */
  const [propostos, setPropostos] = useState<Set<string>>(new Set());
  const escreveSquad = (novo: StudioSquad) => {
    if (!squad || !recipe) return;
    const tocadas = pecasTocadas({ squad, recipe }, { squad: novo, recipe });
    setPropostos((p) => new Set([...p].filter((id) => !tocadas.has(id))));
    dispatch({ type: "squad/update", squad: novo, savedAt: new Date().toISOString() });
  };
  return (
    <PlanContent
      squad={
        squad && decisaoInicial !== undefined
          ? { ...squad, objectiveChain: { goal: "", decision: decisaoInicial, truth: "" } }
          : squad
      }
      recipe={recipe}
      savedAt={null}
      setSquad={(u) => {
        if (!squad) return;
        escreveSquad(u(squad));
      }}
      propostos={propostos}
      aplicar={(s, r, ids) => {
        dispatch({ type: "squad/update", squad: s, savedAt: new Date().toISOString() });
        if (r.slug === recipe?.slug) dispatch({ type: "recipe/update", recipe: r });
        setPropostos(new Set(ids));
      }}
      propor={propor}
      setRecipe={(u) => {
        if (!recipe) return;
        dispatch({ type: "recipe/update", recipe: u(recipe) });
      }}
      opcoesDeProcesso={state.recipes
        .filter((r) => r.slug !== squad?.recipeSlug)
        .map((r) => ({
          slug: r.slug,
          name: r.name,
          phases: r.phases.length,
        }))}
      onSwitchRecipe={onSwitchRecipe}
      onAddPhase={onAddPhase}
      /* Apagar fase é do compor (pergunta o que aponta para ela); aqui só
         precisa existir para o formulário da fase montar. */
      onRemovePhase={() => {}}
      onOpenMethods={onOpenMethods}
      onEscolherFase={onEscolherFase}
    />
  );
}

function abrir(
  opts: {
    slug?: string;
    decisaoInicial?: string;
    emBranco?: boolean;
    proposta?: SquadProposal;
    inicial?: { squad: StudioSquad; recipe: StudioRecipe };
  } = {},
) {
  const onOpenMethods = vi.fn();
  const onAddPhase = vi.fn();
  const onSwitchRecipe = vi.fn();
  const onEscolherFase = vi.fn();
  const propor = vi.fn<ProporSquad>(async () => (opts.proposta ? [opts.proposta] : []));
  const utils = render(
    /* O `StudioNotFound` tem um link de volta à biblioteca: precisa de um
       router em volta, como a rota real tem. */
    <MemoryRouter>
      <StudioProvider>
        <Harness
          slug={opts.slug ?? alvo.slug}
          onOpenMethods={onOpenMethods}
          decisaoInicial={opts.decisaoInicial}
          onAddPhase={onAddPhase}
          onSwitchRecipe={onSwitchRecipe}
          onEscolherFase={onEscolherFase}
          propor={propor}
          emBranco={opts.emBranco}
          inicial={opts.inicial}
        />
      </StudioProvider>
    </MemoryRouter>,
  );
  return {
    ...utils,
    onOpenMethods,
    onAddPhase,
    onSwitchRecipe,
    onEscolherFase,
    propor,
  };
}

/** "Montar do zero": o squad em branco, com a decisão de /new quando houver. */
const abrirEmBranco = (opts: { decisaoInicial?: string; proposta?: SquadProposal } = {}) =>
  abrir({
    slug: EM_BRANCO.slug,
    emBranco: true,
    decisaoInicial: opts.decisaoInicial,
    proposta: opts.proposta,
  });

/* Propostas fixas para a tela: o que o stub devolve é assunto de
   `propose.test.ts`; aqui o que se pina é o que a tela faz com uma. */
const crise = corpus.recipes.find((r) => r.slug === "crisis-committee")!;
const a1 = corpus.agents[0];
const agenteNovo: StudioAgent = {
  slug: "especialista-x",
  name: "Especialista X",
  archetype: "x",
  description: "Proposto para: x",
  model: null,
  persona: "",
  origin: "panel",
  tensions: [],
  methodBindings: [],
  dossierBindings: [],
};
const propostaExistente: SquadProposal = {
  resumo: "1 do acervo",
  origem: "exemplo",
  processo: { tipo: "existente", recipeSlug: crise.slug, motivo: "perto" },
  elenco: [
    { roleId: crise.roles[0].roleId, agente: { tipo: "acervo", slug: a1.slug }, motivo: "casa" },
  ],
  entregavel: { modulos: [], motivo: "nada" },
};
const propostaComAgenteNovo: SquadProposal = {
  ...propostaExistente,
  elenco: [
    { roleId: crise.roles[0].roleId, agente: { tipo: "novo", draft: agenteNovo }, motivo: "ninguém" },
  ],
};

const squadAtual = () => ultimo!.squads.find((s) => s.slug === alvo.slug)!;
const processoAtual = () => ultimo!.recipes.find((r) => r.slug === alvo.recipeSlug)!;
const fasesEmOrdem = () => [...processoAtual().phases].sort((a, b) => a.ordinal - b.ordinal);

describe("PlanContent", () => {
  beforeEach(() => {
    ultimo = null;
    rolouPara.mockClear();
  });

  it("abre com os cinco blocos na ordem da §6.5", () => {
    abrir();
    const titulos = screen
      .getAllByRole("region")
      .map((el) => el.getAttribute("aria-label"))
      .filter((l): l is string => Boolean(l) && /^\d · /.test(l ?? ""));
    expect(titulos).toEqual([
      "1 · Objetivo central",
      "2 · Agentes",
      "3 · O processo",
      "4 · O que a sessão entrega",
      "5 · Quem confere o entregável",
    ]);
  });

  /* O nome não fica fixo acima da faixa (usuário, 14/09): mora no topo do
     PRIMEIRO slide, e rola com ele. Fixo, ele ficava parado enquanto o
     Processo rolava por baixo. Nos outros slides não há título: o seletor do
     header já diz o squad. */
  it("o nome do squad mora no primeiro slide, e rola com ele", () => {
    abrir();
    const slideDoBloco1 = screen
      .getByRole("region", { name: "1 · Objetivo central" })
      .closest("[data-plan-slide]");
    expect(slideDoBloco1).not.toBeNull();
    expect(screen.getByLabelText("Nome do squad").closest("[data-plan-slide]")).toBe(slideDoBloco1);
  });

  it("sem decisão, o bloco 1 abre com a pergunta de /new — o mesmo texto, uma fonte", () => {
    // Nenhum squad da fixture declara decisão: é o estado de quem chega de
    // "Montar do zero" sem ter respondido, ou de um squad antigo.
    abrir();
    const campo = screen.getByLabelText(DECISION_QUESTION);
    expect(campo).toHaveValue("");
    expect(screen.queryByLabelText("Decisão que esta sessão apoia")).not.toBeInTheDocument();
  });

  it("com decisão, o rótulo é o curto — e não troca enquanto se digita", async () => {
    const user = userEvent.setup();
    abrir({ decisaoInicial: "Entrar ou não em entrega expressa" });
    const campo = screen.getByLabelText("Decisão que esta sessão apoia");
    expect(campo).toHaveValue("Entrar ou não em entrega expressa");
    // Limpar o campo não devolve a pergunta: o rótulo é decidido na chegada.
    await user.clear(campo);
    expect(screen.getByLabelText("Decisão que esta sessão apoia")).toBeInTheDocument();
  });

  it("a decisão escreve o elo e o texto que o motor lê", async () => {
    const user = userEvent.setup();
    abrir();
    const campo = screen.getByLabelText(DECISION_QUESTION);
    await user.type(campo, "Fechar ou não a praça de São Paulo");

    const depois = squadAtual();
    expect(depois.objectiveChain?.decision).toBe("Fechar ou não a praça de São Paulo");
    expect(depois.contextStrategic).toContain("Fechar ou não a praça de São Paulo");
    // Escrita do painel marca a procedência, e o rascunho continua rascunho.
    expect(depois.origin).toBe("panel");
    expect(depois.lifecycle).toBe(alvo.lifecycle);
  });

  /* O contexto entrou no bloco 1 em 2026-09-10 (fim do dia): só se editava no
     canva, e um squad montado pelo plano nascia sem ele. É a chave de squad
     mais lida do motor (todo spawn e o orquestrador), e a dica do rótulo diz
     isso. A Descrição entrou junto e saiu na mesma noite: redundante com a
     decisão, e o único leitor é o subtítulo do card. */
  it("o bloco 1 edita o contexto, com a dica de quem lê, e não pede a descrição", async () => {
    const user = userEvent.setup();
    abrir();
    const bloco = screen.getByLabelText("1 · Objetivo central");
    expect(
      within(bloco).getByRole("button", { name: "Todos os agentes e o orquestrador leem, em toda fase." }),
    ).toBeInTheDocument();
    await user.type(within(bloco).getByLabelText("Contexto"), " Varejo.");
    expect(squadAtual().context.endsWith(" Varejo.")).toBe(true);
    expect(within(bloco).queryByLabelText("Descrição")).not.toBeInTheDocument();
    // Anexar saiu: o arquivo não subia e ninguém lia a lista.
    expect(within(bloco).queryByRole("button", { name: /Anexar/ })).not.toBeInTheDocument();
  });

  /* O entregável é o bloco 4 desde 2026-09-10 (fim do dia). Desde 17/09 o
     bloco É o entregável desenhado, com as MESMAS peças da vista Entregável:
     a Estrutura à esquerda e o documento à direita. Abre só de leitura, e o
     `Editar` (ghost) liga as ações da Estrutura ali mesmo, sem levar à vista
     Entregável. O resumo em nomes (o card do template, `N abas · M
     componentes` e a lista das abas) saiu: a árvore diz isso. */
  it("o bloco 4 desenha o entregável, e Editar liga a edição da Estrutura sem sair do plano", async () => {
    const user = userEvent.setup();
    abrir();
    const bloco = screen.getByLabelText("4 · O que a sessão entrega");
    // O resumo em nomes não existe mais, nem o "pela estrutura" no canto.
    expect(within(bloco).queryByText("Template do entregável")).not.toBeInTheDocument();
    expect(within(bloco).queryByRole("region", { name: "Abas do entregável" })).not.toBeInTheDocument();
    expect(within(bloco).queryByText("pela estrutura")).not.toBeInTheDocument();

    const estrutura = within(bloco).getByRole("complementary", { name: "Estrutura do entregável" });
    // O nome do template encabeça a coluna (17/09), e o cabeçalho saiu da árvore.
    // (a aba e o componente também se chamam assim; o título é o `p` do topo)
    expect(within(estrutura).getByText("Mapa de impactos", { selector: "p" })).toBeInTheDocument();
    expect(
      within(estrutura).queryByRole("button", { name: modulos["cabecalho-da-crise"].nome }),
    ).not.toBeInTheDocument();
    // As três abas do layout da crise continuam na árvore.
    expect(within(estrutura).getByRole("region", { name: "Aba Mapa de impactos" })).toBeInTheDocument();
    // Abre só de leitura.
    expect(within(estrutura).queryByRole("button", { name: /^Renomear a aba/ })).not.toBeInTheDocument();
    expect(within(estrutura).queryByRole("button", { name: "Adicionar aba" })).not.toBeInTheDocument();

    // O `Editar` liga as ações da Estrutura, as mesmas da vista Entregável, e não sai do plano.
    const continuar = within(bloco).getByRole("button", { name: /^Continuar para/ });
    expect(continuar).toBeEnabled();
    await user.click(within(bloco).getByRole("button", { name: "Editar" }));
    // Em edição o `Continuar` espera o `Concluir edição` (05/11).
    expect(continuar).toBeDisabled();
    expect(within(estrutura).getByRole("button", { name: "Renomear a aba Processo" })).toBeInTheDocument();
    expect(
      within(estrutura).getByRole("button", { name: `Tirar ${modulos["leitura-transversal"].nome}` }),
    ).toBeInTheDocument();
    expect(within(estrutura).getAllByRole("button", { name: "Adicionar componente" }).length).toBeGreaterThan(0);
    expect(within(estrutura).getByRole("button", { name: "Adicionar aba" })).toBeInTheDocument();

    // O documento é o real: as três abas do layout da crise, e o bloco desenhado.
    const documento = within(bloco).getByRole("region", { name: "Documento do entregável" });
    expect(within(documento).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Recomendação",
      "Mapa de impactos",
      "Processo",
    ]);
    expect(
      within(documento).getByRole("region", { name: modulos["recomendacao-estrategica"].nome }),
    ).toBeInTheDocument();

    // `Concluir edição` volta à leitura.
    await user.click(within(bloco).getByRole("button", { name: "Concluir edição" }));
    expect(within(estrutura).queryByRole("button", { name: /^Renomear a aba/ })).not.toBeInTheDocument();
    expect(within(bloco).getByRole("button", { name: "Editar" })).toBeInTheDocument();
    expect(continuar).toBeEnabled();
  });

  /* Editar a Estrutura no bloco 4 grava no squad, sem sair do Workflows: o
     mesmo `gravarAbas` da vista Entregável, e o documento ao lado acompanha. */
  it("renomear a aba e tirar um componente no bloco 4 gravam no squad", async () => {
    const user = userEvent.setup();
    abrir();
    const bloco = screen.getByLabelText("4 · O que a sessão entrega");
    const estrutura = within(bloco).getByRole("complementary", { name: "Estrutura do entregável" });
    const documento = within(bloco).getByRole("region", { name: "Documento do entregável" });

    await user.click(within(bloco).getByRole("button", { name: "Editar" }));
    await user.click(within(estrutura).getByRole("button", { name: "Renomear a aba Processo" }));
    const campo = within(estrutura).getByRole("textbox", { name: "Nome da aba" });
    await user.clear(campo);
    await user.type(campo, "Bastidores{Enter}");
    const gravado = () => squadBySlug(ultimo!, alvo.slug)!;
    expect(gravado().deliverableTabs!.map((a) => a.label)).toEqual([
      "Recomendação",
      "Mapa de impactos",
      "Bastidores",
    ]);
    expect(within(documento).getByRole("tab", { name: "Bastidores" })).toBeInTheDocument();

    await user.click(
      within(estrutura).getByRole("button", { name: `Tirar ${modulos["leitura-transversal"].nome}` }),
    );
    expect(gravado().deliverableModules).not.toContain("leitura-transversal");
  });

  /* Até 05/11 o nome da estrutura só se renomeava na biblioteca: em edição, o
     topo da coluna tem o mesmo lápis e o mesmo campo, e o nome vai para o squad
     (`deliverableNome`). */
  it("em edição, o nome da estrutura se renomeia no bloco 4, e só lido fora dela", async () => {
    const user = userEvent.setup();
    abrir();
    const bloco = screen.getByLabelText("4 · O que a sessão entrega");
    const estrutura = within(bloco).getByRole("complementary", { name: "Estrutura do entregável" });
    expect(within(estrutura).queryByRole("button", { name: "Renomear a estrutura" })).not.toBeInTheDocument();

    await user.click(within(bloco).getByRole("button", { name: "Editar" }));
    await user.click(within(estrutura).getByRole("button", { name: "Renomear a estrutura" }));
    const campo = within(estrutura).getByRole("textbox", { name: "Nome da estrutura" });
    await user.clear(campo);
    await user.type(campo, "Leitura da crise{Enter}");
    expect(within(estrutura).getByText("Leitura da crise", { selector: "p" })).toBeInTheDocument();
    expect(squadBySlug(ultimo!, alvo.slug)!.deliverableNome).toBe("Leitura da crise");
  });

  /* Clicar numa linha da Estrutura abre a aba daquele componente no documento
     — o mesmo aceso da vista Entregável, e a razão de a árvore não ser
     decoração. */
  it("clicar num componente da Estrutura abre a aba dele no documento", async () => {
    const user = userEvent.setup();
    abrir();
    const bloco = screen.getByLabelText("4 · O que a sessão entrega");
    const estrutura = within(bloco).getByRole("complementary", { name: "Estrutura do entregável" });
    const documento = within(bloco).getByRole("region", { name: "Documento do entregável" });
    expect(within(documento).getByRole("tab", { selected: true })).toHaveTextContent("Recomendação");

    await user.click(within(estrutura).getByRole("button", { name: modulos["leitura-transversal"].nome }));
    expect(within(documento).getByRole("tab", { selected: true })).toHaveTextContent("Mapa de impactos");
  });

  /* A fila AVISA quem embute o plano (2026-09-10): no compor, o galho do
     Processo na trilha mostra a mesma escolha, e enquanto eram dois estados
     clicar aqui deixava a árvore marcando a fase anterior. */
  it("trocar de fase na fila avisa quem embute o plano", async () => {
    const user = userEvent.setup();
    const { onEscolherFase } = abrir();
    const bloco = screen.getByLabelText("3 · O processo");

    await user.click(within(bloco).getAllByRole("tab")[1]);

    expect(onEscolherFase).toHaveBeenCalledWith(fasesEmOrdem()[1].phaseId);
    const abas = within(bloco).getAllByRole("tab");
    expect(abas[1]).toHaveAttribute("aria-selected", "true");
    expect(abas[0]).toHaveAttribute("aria-selected", "false");
  });

  /* O checkpoint mudou de lugar em 2026-09-09: escolhia-se no bloco 4, que
     lia a sessão inteira, e passou a se escolher DENTRO da fase, no bloco 3.
     De 14/09 a 23/09 foi "Tem interação humana na fase?" com os quatro graus
     do PRD §4.4; em 23/09 foi um seletor de três respostas, e na noite do
     mesmo dia, depois da reunião, "A fase tem validação humana (HITL)?" com
     o checkbox da obrigatória. Até 14/09 era o trio Auto · Manual · Escuta. */
  it("o HITL é um interruptor, e ligado pergunta se a validação é obrigatória", async () => {
    const user = userEvent.setup();
    abrir();
    const bloco = screen.getByLabelText("3 · O processo");

    // A fase se abre no próprio plano: a fila é um `tablist` (2026-09-10) e
    // a primeira já vem marcada; clicar nela é só garantir.
    const abas = within(bloco).getAllByRole("tab");
    expect(abas).toHaveLength(processoAtual().phases.length);
    await user.click(abas[0]);

    const cartao = within(bloco).getByRole("group", { name: /^HITL da fase 1/ });
    const interruptor = within(cartao).getByRole("switch", {
      name: /A fase tem validação humana \(HITL\)\?/,
    });
    const obrigatoria = () =>
      within(cartao).queryByRole("checkbox", { name: "A validação é obrigatória para o usuário" });
    // O seletor de três respostas e os graus saíram (23/09, depois da reunião).
    expect(within(bloco).queryByRole("radio", { name: "Só no Manual" })).toBeNull();
    expect(within(bloco).queryByRole("radio", { name: "Decido" })).toBeNull();

    // Desligado: a fase não para, e o checkbox nem aparece.
    if (interruptor.getAttribute("aria-checked") === "true") await user.click(interruptor);
    expect(fasesEmOrdem()[0].spec.participation).toBe("none");
    expect(fasesEmOrdem()[0].spec.hitl).toBe(false);
    expect(obrigatoria()).toBeNull();

    // Ligado: para só no Manual, e a obrigatória nasce desmarcada.
    await user.click(interruptor);
    expect(participationOf(fasesEmOrdem()[0].spec)).toBe("gate");
    expect(fasesEmOrdem()[0].spec.hitl).toBe(true);
    expect("gateRequired" in fasesEmOrdem()[0].spec).toBe(false);
    expect(obrigatoria()).not.toBeChecked();
    // O tooltip é a única explicação, e não fala do modo da sessão (23/09).
    expect(within(cartao).getByRole("button", { name: OBRIGATORIA_HINT })).toBeInTheDocument();
    expect(OBRIGATORIA_HINT).not.toMatch(/Auto|Manual/);
    expect(within(cartao).queryByText(/Em Auto|modo Auto/)).toBeNull();

    // Obrigatória: para mesmo em Auto.
    await user.click(obrigatoria()!);
    expect(fasesEmOrdem()[0].spec.participation).toBe("gate");
    expect(fasesEmOrdem()[0].spec.gateRequired).toBe(true);

    // Desligar a validação leva a obrigatória junto.
    await user.click(interruptor);
    expect(fasesEmOrdem()[0].spec.participation).toBe("none");
    expect("gateRequired" in fasesEmOrdem()[0].spec).toBe(false);
    expect(obrigatoria()).toBeNull();
  });

  /* A sugestão (23/09): o método pede o usuário (`validacao-humana:` no card),
     alguém que senta na fase o carrega no modo da forma, e a fase não para. */
  it("o cartão HITL sugere ligar quando alguém na fase pode usar um método que pede o usuário", async () => {
    const user = userEvent.setup();
    const comite = corpus.squads.find((s) => s.slug === "opportunity-committee")!;
    abrir({ slug: comite.slug });
    /* `processoAtual()` e `squadAtual()` olham o `alvo` do arquivo (o comitê de
       crise); aqui o squad é outro, então a leitura do estado é local. */
    const squadDoComite = () => ultimo!.squads.find((s) => s.slug === comite.slug)!;
    const fasesDoComite = () =>
      [...ultimo!.recipes.find((r) => r.slug === comite.recipeSlug)!.phases].sort((a, b) => a.ordinal - b.ordinal);
    const bloco = screen.getByLabelText("3 · O processo");
    const abas = within(bloco).getAllByRole("tab");
    // A fase 2 (a leitura setorial): o pesquisador de design senta nela e tem
    // o Grupo-alvo e o Mapa de atores no modo `inquiry`, que a forma serve.
    await user.click(abas[1]);
    const cartao = within(bloco).getByRole("group", { name: /^HITL da fase 2/ });
    const interruptor = within(cartao).getByRole("switch");
    if (interruptor.getAttribute("aria-checked") === "true") await user.click(interruptor);

    const esperado = textoDaSugestao(
      sugestoesDeValidacao(fasesDoComite()[1].spec, squadDoComite().members, ultimo!.agents, ultimo!.methods),
    );
    // Dois agentes (o especialista de setor tem o Mapa de atores): o texto vai ao plural.
    expect(esperado).toMatch(/podem? usar .*, que pedem? validação do usuário\./);
    expect(within(cartao).getByText(/pedem? validação do usuário/).textContent).toBe(esperado);

    await user.click(within(cartao).getByRole("button", { name: "Ligar validação" }));
    expect(participationOf(fasesDoComite()[1].spec)).toBe("gate");
    expect(within(cartao).queryByRole("button", { name: "Ligar validação" })).toBeNull();
    expect(within(cartao).queryByText(esperado)).toBeNull();

    // A fase 4 (clustering, só o sintetizador) não tem quem peça o usuário.
    await user.click(abas[3]);
    const semSugestao = within(bloco).getByRole("group", { name: /^HITL da fase 4/ });
    expect(within(semSugestao).queryByRole("button", { name: "Ligar validação" })).toBeNull();
  });

  /* O bloco "Onde você entra" saiu em 2026-09-10. Ele listava as mesmas fases
     que o bloco 3 lista logo acima, para acrescentar o modo e uma frase — e
     era só leitura, então quem lia ali tinha de subir para mudar. O modo virou
     ícone na fila do bloco 3 (ef7b7a33) e a contagem entrou no resumo dele. */
  it("o bloco Onde você entra saiu, e o resumo do processo conta as pausas", () => {
    abrir();
    expect(screen.queryByLabelText("4 · Onde você entra")).toBeNull();
    expect(screen.queryByText("Onde você entra")).toBeNull();
    // A contagem que era o cabeçalho do bloco 4 agora é a segunda metade do
    // resumo do bloco 3: o Comitê de Crise tem 3 fases e para em 1.
    const bloco = screen.getByLabelText("3 · O processo");
    expect(within(bloco).getByText("3 fases · 1 para com você")).toBeInTheDocument();
  });

  /* A postura é "Regras do squad" (era "Regras da mesa", 11/09 a 15/09) e
     mora no bloco 2 desde 2026-09-11. Entrou no plano em 10/09 como bloco do
     orquestrador, e o título mentia: o motor a injeta no orquestrador E em
     cada agente (`runner._agent_system`), e o usuário a mandou para onde
     está quem a lê. Escreve a mesma chave que a aba Code mostra. */
  it("as regras do squad estão no bloco 2, dizem quem as lê, e gravam", async () => {
    const user = userEvent.setup();
    abrir();
    const bloco = screen.getByLabelText("2 · Agentes");
    expect(within(bloco).getByText("Regras do squad")).toBeInTheDocument();
    // Quem lê está na dica do rótulo (ícone com o texto como nome).
    expect(
      within(bloco).getByRole("button", { name: "Valem em toda fase. O orquestrador e todos os agentes leem." }),
    ).toBeInTheDocument();
    // E o bloco 5 do orquestrador não existe mais.
    expect(screen.queryByLabelText(/Como o orquestrador conduz/)).not.toBeInTheDocument();
    expect(screen.queryByText("Roteiro por fase")).not.toBeInTheDocument();

    // Escreve e SÓ ENTÃO adiciona: o botão nasce desabilitado e o campo é que
    // guarda o rascunho, então a ordem inversa não grava nada.
    const antes = squadAtual().posture?.length ?? 0;
    await user.type(
      within(bloco).getByLabelText("Nova regra do squad"),
      "nunca prometa prazo",
    );
    // Nome exato: "Adicionar assento" mora no mesmo bloco desde que as regras
    // vieram para cá.
    await user.click(within(bloco).getByRole("button", { name: "Adicionar regra" }));

    const depois = squadAtual().posture ?? [];
    expect(depois).toHaveLength(antes + 1);
    expect(depois[depois.length - 1]).toBe("nunca prometa prazo");
    // O resumo do bloco Agentes conta as regras.
    expect(within(bloco).getByText(new RegExp(`agentes · ${antes + 1} regras?$`))).toBeInTheDocument();
  });

  /* A condução do orquestrador é a primeira linha de "Quem participa" da
     fase desde 2026-09-11, e não mais um "Roteiro por fase" no bloco 5: as
     duas chaves (`orchestrator` / `orchestrator_auto`) são entradas do mesmo
     `tarefa_por_especialista` das outras linhas. O popup grava no Salvar, e
     vazio apaga a chave. O segundo campo (sem você) só aparece na fase com
     checkpoint: a primeira do comitê de crise é `participacao: gate`. */
  it("a linha do orquestrador na fase grava a condução, e o campo sem você só com checkpoint", async () => {
    const user = userEvent.setup();
    abrir();
    const bloco = screen.getByLabelText("3 · O processo");
    const primeira = fasesEmOrdem()[0];
    const nome = squadAtual().orchestratorTitle.trim() || "Orquestrador";
    // Sem interruptor: o orquestrador conduz toda fase, e a linha mostra a coroa.
    expect(within(bloco).queryByRole("switch", { name: `${nome} participa desta fase` })).not.toBeInTheDocument();
    expect(within(bloco).getAllByRole("img", { name: "Conduz as fases" }).length).toBeGreaterThan(0);

    const botao = () =>
      within(bloco).getByRole("button", { name: new RegExp(`^(Definir condução|Condução específica) de ${nome}$`) });
    // A fixture do comitê já escreve `orchestrator` na primeira fase. O botão é só
    // ícone desde 21/10: o estado está no nome acessível (e no tooltip).
    expect(botao()).toHaveAccessibleName(
      (primeira.spec.tasks.orchestrator ?? primeira.spec.tasks.orchestrator_auto) ? /^Condução específica/ : /^Definir condução/,
    );

    await user.click(botao());
    const popup = await screen.findByRole("dialog", { name: /conduz esta fase/i });
    const conducao = within(popup).getByLabelText(`Condução de ${nome}`);
    await user.clear(conducao);
    await user.type(conducao, "Valide os critérios.");
    expect(paraComVoce(participationOf(primeira.spec))).toBe(true);
    const semVoce = within(popup).getByLabelText("Quando a sessão roda sem você");
    await user.clear(semVoce);
    await user.type(semVoce, "Siga sem parar.");
    await user.click(within(popup).getByRole("button", { name: "Salvar" }));

    expect(fasesEmOrdem()[0].spec.tasks.orchestrator).toBe("Valide os critérios.");
    expect(fasesEmOrdem()[0].spec.tasks.orchestrator_auto).toBe("Siga sem parar.");
    expect(botao()).toHaveAccessibleName(/^Condução específica/);

    // Esvaziar os dois e salvar apaga as chaves.
    await user.click(botao());
    const vazio = await screen.findByRole("dialog", { name: /conduz esta fase/i });
    await user.clear(within(vazio).getByLabelText(`Condução de ${nome}`));
    await user.clear(within(vazio).getByLabelText("Quando a sessão roda sem você"));
    await user.click(within(vazio).getByRole("button", { name: "Salvar" }));
    expect(fasesEmOrdem()[0].spec.tasks.orchestrator).toBeUndefined();
    expect(fasesEmOrdem()[0].spec.tasks.orchestrator_auto).toBeUndefined();
    expect(botao()).toHaveAccessibleName(/^Definir condução/);
  });

  /* Os direitos de desvio saíram do plano em 2026-09-10 (fim do dia): sem
     chave no parser (`orquestrador:` só aceita `titulo`) e sem leitor no
     motor. O contrato fica em `orchestrator-rights.ts` para a volta. */
  it("os direitos do orquestrador não estão no plano", () => {
    abrir();
    expect(screen.queryByRole("switch", { name: /^Aprofundar um ponto/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/de 4$/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Teto de desvios por sessão")).not.toBeInTheDocument();
  });

  /* "Ligada" com "Dimensões padrão" é modo suportado: sem rubrica o juiz
     aplica as seis dimensões canônicas. A tela dizia "Sem verificação" nesse
     estado e o sumário o marcava pendente (2026-09-10, fim do dia). */
  it("a verificação ligada sem rubrica não diz 'sem verificação' nem fica pendente", async () => {
    const user = userEvent.setup();
    abrir();
    const bloco = screen.getByLabelText("5 · Quem confere o entregável");
    /* Um interruptor, e não o par Desligada · Ligada (2026-09-10, noite): o
       estado está no Switch, e o título não muda com ele — "Sem verificação"
       num interruptor deixava em aberto o que ligá-lo liga. */
    const verificacao = within(bloco).getByRole("switch", { name: /^Verificação final/ });
    // Os squads da crise declaram a verificação ligada: o interruptor nasce ligado.
    expect(verificacao).toBeChecked();

    await user.click(verificacao);
    expect(verificacao).not.toBeChecked();
    expect(within(bloco).getByText("desligada")).toBeInTheDocument();
    expect(within(bloco).getByText("Verificação final")).toBeInTheDocument();
    expect(within(bloco).queryByText("Sem verificação")).not.toBeInTheDocument();

    await user.click(verificacao);
    expect(verificacao).toBeChecked();
    expect(within(bloco).getByText(/ligada · /)).toBeInTheDocument();
    // A frase "Sem verificação, ninguém confere…" não existe em lugar nenhum.
    expect(within(bloco).queryByText(/ninguém confere se o entregável/)).not.toBeInTheDocument();
    expect(within(bloco).queryByRole("radio")).not.toBeInTheDocument();
  });

  /* O critério mora em Métodos (é um método `kind: rubric`), e o bloco 5 só
     escolhe entre eles: o botão na linha do rótulo leva para lá, e a ajuda
     que repetia a descrição da rubrica saiu (usuário, 2026-09-21: "os
     critérios não fica claro aonde isso é definido"). */
  it("o critério leva a Métodos, e não repete a descrição da rubrica", async () => {
    const user = userEvent.setup();
    const { onOpenMethods } = abrir();
    const bloco = screen.getByLabelText("5 · Quem confere o entregável");
    expect(within(bloco).queryByText(/Rubrica de qualidade/)).not.toBeInTheDocument();
    await user.click(within(bloco).getByRole("button", { name: "Editar em Métodos" }));
    expect(onOpenMethods).toHaveBeenCalledTimes(1);
  });

  it("slug que não existe devolve à biblioteca em vez de tela branca", () => {
    abrir({ slug: "nao-existe-este-squad" });
    expect(screen.getByText(/não está na biblioteca/)).toBeInTheDocument();
  });

  it("não tem CAPSLOCK em nenhuma string da tela", () => {
    const { container } = abrir();
    for (const el of within(container).getAllByText(/\S/, { selector: "*" })) {
      const proprio = Array.from(el.childNodes)
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? "")
        .join("");
      const letras = proprio.replace(/[^a-zA-ZÀ-ÿ]/g, "");
      if (letras.length < 4) continue;
      expect(letras).not.toBe(letras.toUpperCase());
    }
  });
  describe("processo em branco (Montar do zero)", () => {
    it("sem fases, o bloco 3 abre as duas portas, e a lista vem ordenada pela decisão", async () => {
      const { onSwitchRecipe } = abrirEmBranco({ decisaoInicial: "responder a uma crise" });
      const bloco = screen.getByRole("region", { name: "3 · O processo" });
      expect(within(bloco).getByText("Sem fases ainda")).toBeInTheDocument();
      const lista = within(bloco).getByRole("list", { name: "Processos existentes" });
      const primeira = within(lista).getAllByRole("button")[0];
      expect(primeira).toHaveTextContent(/crise|crisis/i);
      expect(primeira).not.toHaveTextContent(/usado por/);
      await userEvent.click(primeira);
      expect(onSwitchRecipe).toHaveBeenCalledWith("crisis-committee");
    });

    it("começar pela primeira fase abre o diálogo de fase de quem embute o plano", async () => {
      const { onAddPhase } = abrirEmBranco({ decisaoInicial: "x" });
      await userEvent.click(screen.getByRole("button", { name: "Começar pela primeira fase" }));
      expect(onAddPhase).toHaveBeenCalledTimes(1);
    });

    it("a lista não traz o processo próprio (vazio) nem grita erro", () => {
      abrirEmBranco({ decisaoInicial: "x" });
      const bloco = screen.getByRole("region", { name: "3 · O processo" });
      expect(within(bloco).queryByText(/squad-novo-receita/)).not.toBeInTheDocument();
      expect(screen.queryByText(/não roda sem processo/)).not.toBeInTheDocument();
    });
  });
  describe("Sugerir squad", () => {
    const squadEmBranco = () => ultimo!.squads.find((s) => s.slug === EM_BRANCO.slug)!;

    it("enquanto sugere, o botão gira e não aceita outro clique", async () => {
      const { propor } = abrirEmBranco({ decisaoInicial: "x" });
      propor.mockImplementationOnce(() => new Promise(() => {}));
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      const botao = screen.getByRole("button", { name: /Sugerindo…/ });
      expect(botao).toHaveAttribute("aria-busy", "true");
      expect(botao).toBeDisabled();
    });

    it("sem decisão, o botão fica desabilitado", () => {
      abrir();
      expect(screen.getByRole("button", { name: "Sugerir squad" })).toBeDisabled();
    });

    it("squad em branco: sugerir aplica sem diálogo, cria o agente novo e sela as peças", async () => {
      const { propor } = abrirEmBranco({ decisaoInicial: "x", proposta: propostaComAgenteNovo });
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      expect(propor).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(ultimo!.agents.some((a) => a.slug === agenteNovo.slug)).toBe(true);
      expect(squadEmBranco().members[0].agentSlug).toBe(agenteNovo.slug);
      // O processo proposto entra como cópia na receita própria (Daily de 22/10).
      expect(squadEmBranco().recipeSlug).toBe(`${squadEmBranco().slug}-receita`);
      // O selo `proposto` não se desenha mais na mesa (usuário, 11/09): o
      // que diz que houve proposta é o `Sugerir de novo` e a nota dela.
      expect(screen.queryByText("proposto")).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Sugerir de novo" })).toBeInTheDocument();
      expect(screen.getByText(/Proposta de exemplo/)).toBeInTheDocument();
    });

    it("com mesa, sugerir abre o diálogo com quem sai e quem entra; cancelar não escreve", async () => {
      abrir({ decisaoInicial: "x", proposta: propostaExistente });
      const antes = squadAtual().members;
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      const dialogo = await screen.findByRole("dialog", { name: "Substituir a mesa e o processo?" });
      expect(within(dialogo).getByText(/Sai da mesa:/)).toBeInTheDocument();
      expect(dialogo).toHaveTextContent(/Processo: de \d+ fases? para \d+/);
      await userEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));
      expect(squadAtual().members).toEqual(antes);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("substituir no diálogo aplica a proposta inteira", async () => {
      abrir({ decisaoInicial: "x", proposta: propostaExistente });
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      const dialogo = await screen.findByRole("dialog", { name: "Substituir a mesa e o processo?" });
      await userEvent.click(within(dialogo).getByRole("button", { name: "Substituir" }));
      expect(squadAtual().members.map((m) => m.agentSlug)).toEqual([a1.slug]);
    });

    it("tirar o agente proposto do assento tira a pessoa da mesa", async () => {
      abrirEmBranco({ decisaoInicial: "x", proposta: propostaExistente });
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      expect(squadEmBranco().members.map((m) => m.agentSlug)).toEqual([a1.slug]);
      await userEvent.click(screen.getByRole("button", { name: "Remover" }));
      expect(squadEmBranco().members).toEqual([]);
    });

    it("o que se edita enquanto a proposta vem continua depois que ela entra", async () => {
      /* A LLM real leva ~11 s (01/11): a proposta entrava sobre o squad do CLIQUE e
         apagava o nome digitado na espera, que o Salvar já tinha gravado. */
      const { propor } = abrirEmBranco({ decisaoInicial: "x" });
      let entregar: (p: SquadProposal[]) => void = () => {};
      propor.mockImplementationOnce(() => new Promise((ok) => { entregar = ok; }));
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      await userEvent.type(screen.getByPlaceholderText("Nome do squad"), "Seguro por assinatura");
      await act(async () => entregar([propostaComAgenteNovo]));
      expect(squadEmBranco().name).toBe("Seguro por assinatura");
      expect(squadEmBranco().members[0].agentSlug).toBe(agenteNovo.slug);
    });

    describe("com processo na tela (AD-49)", () => {
      /* O squad copiou o comitê de crise e a mesa não ocupa o último papel: o rascunho
         não guarda assento vago, então o papel saiu da cópia e das fases. */
      const vago = crise.roles[crise.roles.length - 1];
      const ocupados = crise.roles.filter((r) => r.roleId !== vago.roleId);
      const RECEITA_MEIO: StudioRecipe = {
        ...crise,
        slug: "squad-meio-receita",
        origem: crise.slug,
        roles: ocupados,
        phases: crise.phases.map((f) => ({
          ...f,
          spec: { ...f.spec, participants: f.spec.participants.filter((p) => p !== vago.roleId) },
        })),
      };
      const MEIO: StudioSquad = {
        ...EM_BRANCO,
        slug: "squad-meio",
        name: "Meio",
        recipeSlug: RECEITA_MEIO.slug,
        members: ocupados.map((r, i) => ({
          role: r.roleId,
          agentSlug: corpus.agents[i].slug,
          dossierSlug: null,
          ordinal: i,
        })),
      };
      const inicial = { squad: MEIO, recipe: RECEITA_MEIO };
      const doMeio = () => ultimo!.squads.find((x) => x.slug === MEIO.slug)!;
      const receitaDoMeio = () => ultimo!.recipes.find((r) => r.slug === RECEITA_MEIO.slug)!;
      const fasesComOVago = crise.phases
        .filter((f) => f.spec.primitive !== "synthesis")
        .filter((f) => f.spec.participants.includes(vago.roleId) || f.spec.participants.includes("all"))
        .map((f) => f.phaseId);
      const escolhido = corpus.agents[ocupados.length];
      const completar: SquadProposal = {
        resumo: "1 assento preenchido com o acervo",
        origem: "motor",
        modo: "completar",
        processo: {
          tipo: "completar",
          roles: [vago],
          fases: Object.fromEntries(fasesComOVago.map((id) => [id, [vago.roleId]])),
        },
        elenco: [{ roleId: vago.roleId, agente: { tipo: "acervo", slug: escolhido.slug }, motivo: "cobre" }],
        entregavel: { modulos: [], motivo: "O entregável fica como está." },
      };
      const completo: SquadProposal = {
        ...completar,
        modo: "completo",
        processo: { tipo: "completar", roles: [], fases: {} },
        elenco: [],
      };
      const abrirMeio = (proposta: SquadProposal) =>
        abrir({ slug: MEIO.slug, inicial, decisaoInicial: "x", proposta });

      it("o pedido leva o squad da tela, com o assento vago do processo de origem", async () => {
        const { propor } = abrirMeio(completar);
        await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
        const entrada = propor.mock.calls[0][0];
        expect(entrada.squad?.assentos.map((a) => a.agente)).toEqual([
          ...MEIO.members.map((m) => m.agentSlug),
          null,
        ]);
        expect(entrada.squad?.vagos.map((v) => [v.papel.roleId, v.fases])).toEqual([
          [vago.roleId, fasesComOVago],
        ]);
        expect(entrada.squad?.fases.map((f) => f.slug)).toEqual(
          [...RECEITA_MEIO.phases].sort((a, b) => a.ordinal - b.ordinal).map((f) => f.phaseId),
        );
      });

      it("completar preenche só o assento vago, sem diálogo, e devolve o papel às fases", async () => {
        expect(fasesComOVago.length).toBeGreaterThan(0);
        abrirMeio(completar);
        const membrosAntes = doMeio().members;
        const fasesAntes = receitaDoMeio().phases;
        await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(doMeio().members.slice(0, membrosAntes.length)).toEqual(membrosAntes);
        expect(doMeio().members[doMeio().members.length - 1]).toMatchObject({ role: vago.roleId, agentSlug: escolhido.slug });
        expect(receitaDoMeio().roles.map((r) => r.roleId)).toEqual([
          ...ocupados.map((r) => r.roleId),
          vago.roleId,
        ]);
        for (const fase of receitaDoMeio().phases) {
          const antes = fasesAntes.find((f) => f.phaseId === fase.phaseId)!;
          const volta = fasesComOVago.includes(fase.phaseId) && !antes.spec.participants.includes("all");
          expect(fase.spec.participants).toEqual(
            volta ? [...antes.spec.participants, vago.roleId] : antes.spec.participants,
          );
          expect(fase.spec.name).toBe(antes.spec.name);
        }
        expect(toast.success).toHaveBeenCalledWith("Assentos vagos preenchidos", expect.anything());
      });

      it("completo: a tela avisa que não há assento vago e nada muda", async () => {
        abrirMeio(completo);
        const antes = { members: doMeio().members, recipe: receitaDoMeio() };
        await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
        expect(toast.info).toHaveBeenCalledWith("Não há assento vago para sugerir", expect.anything());
        expect(doMeio().members).toEqual(antes.members);
        expect(receitaDoMeio()).toEqual(antes.recipe);
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      });

      it("se o motor falha no completar, a tela diz e o rascunho fica como estava", async () => {
        const { propor } = abrirMeio(completar);
        propor.mockRejectedValueOnce(new Error("502"));
        const antes = { members: doMeio().members, recipe: receitaDoMeio() };
        await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
        expect(toast.error).toHaveBeenCalledWith("A sugestão não veio", {
          description: "O rascunho ficou como estava. Tente de novo.",
        });
        expect(doMeio().members).toEqual(antes.members);
        expect(receitaDoMeio()).toEqual(antes.recipe);
      });
    });

    it("sem proposta, a tela diz que a sugestão não veio e nada muda", async () => {
      abrirEmBranco({ decisaoInicial: "x" });
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      expect(squadEmBranco().members).toEqual([]);
      expect(screen.getByRole("button", { name: "Sugerir squad" })).toBeInTheDocument();
    });
  });
  describe("o plano cresce na ordem da §6.5 (Montar do zero)", () => {
    const blocos = () =>
      screen
        .getAllByRole("region")
        .map((el) => el.getAttribute("aria-label"))
        .filter((l): l is string => Boolean(l) && /^\d · /.test(l ?? ""));

    it("sem decisão, só o bloco 1 está na tela", () => {
      abrirEmBranco();
      expect(blocos()).toEqual(["1 · Objetivo central"]);
    });

    it("com decisão, Agentes e Processo abrem juntos; o resto espera", () => {
      abrirEmBranco({ decisaoInicial: "x" });
      expect(blocos()).toEqual([
        "1 · Objetivo central",
        "2 · Agentes",
        "3 · O processo",
      ]);
    });

    it("digitar a decisão abre a mesa e o processo sem sair da tela", async () => {
      abrirEmBranco();
      await userEvent.type(screen.getByLabelText(DECISION_QUESTION), "decidir algo");
      expect(blocos()).toContain("2 · Agentes");
      expect(blocos()).toContain("3 · O processo");
    });

    it("a proposta aplicada abre o resto do plano", async () => {
      abrirEmBranco({ decisaoInicial: "x", proposta: propostaExistente });
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      expect(blocos()).toHaveLength(5);
    });

    it("um squad da biblioteca sem decisão continua mostrando o que já respondeu", () => {
      abrir();
      expect(blocos()).toHaveLength(5);
    });
  });
  describe("o plano anda", () => {
    /* Três, e não cinco: o bloco 1 anda pelo `Sugerir squad`, e o 5 é o fim
       do plano (o `Abrir no canva` saiu com o canva, em 11/09). */
    it("o pé de cada bloco leva ao seguinte, do 2 ao 4", async () => {
      abrir();
      expect(
        screen.getAllByRole("button", { name: /^Continuar para / }).map((b) => b.getAttribute("aria-label")),
      ).toEqual([
        "Continuar para Processo",
        "Continuar para Entregável",
        "Continuar para Verificação",
      ]);
      await userEvent.click(screen.getByRole("button", { name: "Continuar para Processo" }));
      expect(rolouPara).toHaveBeenCalledWith("processo");
    });

    it("sugerir squad termina no bloco seguinte, que é onde a proposta caiu", async () => {
      abrirEmBranco({ decisaoInicial: "x", proposta: propostaExistente });
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      expect(rolouPara).toHaveBeenCalledWith("mesa");
    });

    it("sem proposta, ninguém sai do lugar", async () => {
      abrirEmBranco({ decisaoInicial: "x" });
      await userEvent.click(screen.getByRole("button", { name: "Sugerir squad" }));
      expect(rolouPara).not.toHaveBeenCalled();
    });

    /* Processo sem fases trava o Entregável, que é o bloco seguinte desde
       2026-09-10 (fim do dia): a resposta que falta está no bloco em que se
       está, e o botão diz isso do mesmo jeito que o índice. */
    it("o próximo bloco ainda travado deixa o botão inativo", () => {
      abrirEmBranco({ decisaoInicial: "x" });
      expect(screen.getByRole("button", { name: "Continuar para Entregável" })).toBeDisabled();
    });

    /* A faixa deixou de virar na rolagem em 2026-09-10: ela só anda por
       comando, e a seta é o terceiro comando, ao lado do sumário e do pé. */
    /* Quatro teclas, dois sentidos: o eixo do gesto é o X, mas a ordem da §6.5
       se lê de cima para baixo, então ↓ avança junto com → e ↑ volta com ←. */
    it.each(["ArrowRight", "ArrowDown"])(
      "%s vira para o bloco seguinte, pela mesma âncora dos botões",
      async (tecla) => {
        abrir();
        await userEvent.keyboard(`{${tecla}}`);
        expect(rolouPara).toHaveBeenCalledWith("mesa");
      },
    );

    /* Sem layout, `blocoAtivo` fica `null` e a leitura parte do primeiro bloco
       (ver o `clientWidth` do `medir`): daqui não há anterior para onde ir. */
    it.each(["ArrowLeft", "ArrowUp"])("%s no primeiro bloco não anda", async (tecla) => {
      abrir();
      await userEvent.keyboard(`{${tecla}}`);
      expect(rolouPara).not.toHaveBeenCalled();
    });

    /* ↓ num `textarea` é o cursor descendo de linha, e é o caso que mais dói:
       o bloco 1 é um formulário inteiro. */
    it.each(["ArrowRight", "ArrowDown"])(
      "%s dentro de um campo é do cursor, não do plano",
      async (tecla) => {
        abrir();
        await userEvent.click(screen.getByLabelText(DECISION_QUESTION));
        await userEvent.keyboard(`{${tecla}}`);
        expect(rolouPara).not.toHaveBeenCalled();
      },
    );
  });
});
