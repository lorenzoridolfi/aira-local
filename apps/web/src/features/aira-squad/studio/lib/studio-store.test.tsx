/**
 * studio-store — o reducer e os seletores, sem DOM (funções puras), mais o
 * contrato do provider (seed da fixture; throw fora do provider).
 *
 * O que se pina de comportamento de negócio:
 *  - duplicar NUNCA herda lifecycle/origin: cópia nasce rascunho do painel;
 *  - toda escrita marca origin="panel" (procedência é o contrato da rota futura);
 *  - publicar muda lifecycle E anexa a revisão no topo do histórico;
 *  - o slug único não colide nem com squads do corpus nem com cópias anteriores.
 */

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

import { loadStudioCorpus } from "./studio-fixture";
import type { StudioAgent, StudioDossier } from "./studio-types";
import {
  StudioProvider,
  agentBySlug,
  recipeBySlug,
  squadBySlug,
  squadsUsingAgent,
  squadsUsingRecipe,
  freeSquadSlug,
  NENHUM_RECURSO,
  studioReducer,
  uniqueRecipeSlug,
  uniqueSquadSlug,
  useStudioStore,
  agenteVisivel,
  semArquivados,
  soArquivados,
  type ArquivoDoAgente,
  type ArquivoDoSquad,
  type StudioState,
} from "./studio-store";

function estadoInicial(): StudioState {
  const corpus = loadStudioCorpus();
  return {
    squads: corpus.squads,
    recipes: corpus.recipes,
    agents: corpus.agents,
    agentesCarregados: true,
    methods: corpus.methods,
    dossiers: corpus.dossiers,
    dossiersCarregados: true,
    revisionsBySquad: {},
    savedAtBySquad: {},
    versaoDoBancoPorSquad: {},
    persistidosNaAba: {},
    modulosEditados: {},
    arquivados: {},
    squadsExcluidos: {},
    agentesArquivados: {},
    agentesExcluidos: {},
    revisaoDoArquivo: 0,
    recursosLiberados: NENHUM_RECURSO,
  };
}

describe("studioReducer", () => {
  const estado = estadoInicial();
  const origem = estado.squads[0];

  it("duplicate: a cópia nasce rascunho do painel, sem linhagem e sem aliasing", () => {
    const novo = studioReducer(estado, {
      type: "squad/duplicate",
      sourceSlug: origem.slug,
      newSlug: "copia-de-teste",
      name: "Cópia de teste",
    });
    const copia = squadBySlug(novo, "copia-de-teste");
    expect(copia).not.toBeNull();
    expect(copia!.lifecycle).toBe("draft");
    expect(copia!.origin).toBe("panel");
    // Sem aliasing: mexer na cópia não pode vazar para a origem.
    expect(copia!.members).not.toBe(origem.members);
    expect(copia!.qualityGate).not.toBe(origem.qualityGate);
    // A origem continua intacta (inclusive lifecycle).
    expect(squadBySlug(novo, origem.slug)!.lifecycle).toBe(origem.lifecycle);
  });

  /* O PRD §4.3 diz que cópia entra "sem criar vínculo": o time contém seu
     processo. Até 04/09 a cópia mantinha o `recipeSlug` da origem, então editar
     uma fase na cópia editava o processo da origem — e dos outros squads que o
     usavam. O toast já prometia "a cópia não recebe atualizações da origem", o
     que era verdade para os campos do squad e falso para o processo. */
  it("duplicate: a cópia leva o PROCESSO junto, e ele é só dela", () => {
    const novo = studioReducer(estado, {
      type: "squad/duplicate",
      sourceSlug: origem.slug,
      newSlug: "copia-de-teste",
      name: "Cópia de teste",
    });
    const copia = squadBySlug(novo, "copia-de-teste")!;
    const processoDaCopia = recipeBySlug(novo, copia.recipeSlug)!;

    expect(copia.recipeSlug).not.toBe(origem.recipeSlug);
    expect(processoDaCopia).toBeTruthy();
    expect(squadsUsingRecipe(novo, copia.recipeSlug)).toHaveLength(1);

    // O processo da origem sobrevive intacto, com os mesmos usuários de antes.
    expect(recipeBySlug(novo, origem.recipeSlug)).toBeTruthy();
    expect(squadsUsingRecipe(novo, origem.recipeSlug)).toHaveLength(
      squadsUsingRecipe(estado, origem.recipeSlug).length,
    );

    // Sem aliasing nas fases: editar uma fase da cópia não pode alcançar a origem.
    const original = recipeBySlug(estado, origem.recipeSlug)!;
    expect(processoDaCopia.phases).not.toBe(original.phases);
    expect(processoDaCopia.roles).not.toBe(original.roles);
    expect(processoDaCopia.phases).toHaveLength(original.phases.length);
    expect(processoDaCopia.phases[0]).not.toBe(original.phases[0]);
    expect(processoDaCopia.phases[0].spec).not.toBe(original.phases[0].spec);
    // O conteúdo é o mesmo — copiar é copiar, não recomeçar.
    expect(processoDaCopia.phases[0].spec.name).toBe(original.phases[0].spec.name);
  });

  it("duplicate: dois squads copiados da mesma origem não dividem processo", () => {
    const um = studioReducer(estado, {
      type: "squad/duplicate",
      sourceSlug: origem.slug,
      newSlug: "copia-um",
      name: "Cópia um",
    });
    const dois = studioReducer(um, {
      type: "squad/duplicate",
      sourceSlug: origem.slug,
      newSlug: "copia-dois",
      name: "Cópia dois",
    });
    const a = squadBySlug(dois, "copia-um")!;
    const b = squadBySlug(dois, "copia-dois")!;
    expect(a.recipeSlug).not.toBe(b.recipeSlug);
    expect(recipeBySlug(dois, b.recipeSlug)).toBeTruthy();
  });

  it("duplicate de slug inexistente é no-op", () => {
    expect(
      studioReducer(estado, {
        type: "squad/duplicate",
        sourceSlug: "nao-existe",
        newSlug: "x",
        name: "X",
      }),
    ).toBe(estado);
  });

  it("update: grava com origin='panel' e registra o savedAt", () => {
    const editado = { ...origem, description: "editada no painel" };
    const novo = studioReducer(estado, {
      type: "squad/update",
      squad: editado,
      savedAt: "2026-09-01T14:32:00.000Z",
    });
    const salvo = squadBySlug(novo, origem.slug)!;
    expect(salvo.description).toBe("editada no painel");
    expect(salvo.origin).toBe("panel");
    expect(novo.savedAtBySquad[origem.slug]).toBe("2026-09-01T14:32:00.000Z");
  });

  it("update de squad que não existe é no-op — update não cria", () => {
    const fantasma = { ...origem, slug: "fantasma" };
    expect(
      studioReducer(estado, { type: "squad/update", squad: fantasma, savedAt: "x" }),
    ).toBe(estado);
  });

  it("persisted: o slug provisório sai, o do banco entra (com a receita), e os dois ficam marcados", () => {
    const provisorio = { ...estado.squads[0], slug: "squad-novo", recipeSlug: "squad-novo-receita" };
    const receitaProvisoria = { ...recipeBySlug(estado, estado.squads[0].recipeSlug)!, slug: "squad-novo-receita" };
    const criado = studioReducer(estado, { type: "squad/create", squad: provisorio, recipe: receitaProvisoria });
    const gravado = { ...provisorio, slug: "comite-2027", recipeSlug: "comite-2027-receita" };
    const receitaGravada = { ...receitaProvisoria, slug: "comite-2027-receita" };

    const novo = studioReducer(criado, {
      type: "squad/persisted",
      deSlug: "squad-novo",
      deRecipeSlug: "squad-novo-receita",
      squad: gravado,
      recipe: receitaGravada,
      versao: "1@criado",
    });

    expect(squadBySlug(novo, "squad-novo")).toBeFalsy();
    expect(recipeBySlug(novo, "squad-novo-receita")).toBeFalsy();
    expect(squadBySlug(novo, "comite-2027")).toBe(gravado);
    expect(recipeBySlug(novo, "comite-2027-receita")).toBe(receitaGravada);
    expect(novo.versaoDoBancoPorSquad["comite-2027"]).toBe("1@criado");
    expect(novo.persistidosNaAba).toEqual({ "comite-2027": true, "squad-novo": true });
  });

  it("hydrate: o squad do banco entra, com receita própria, e substitui o da fixture", () => {
    const origem = estado.squads[0];
    const receitaCompartilhada = recipeBySlug(estado, origem.recipeSlug);
    const doBanco = { ...origem, name: "Do banco", recipeSlug: `${origem.slug}-receita` };
    const receita = { ...receitaCompartilhada!, slug: doBanco.recipeSlug };
    const novo = studioReducer(estado, { type: "squad/hydrate", squad: doBanco, recipe: receita, versao: "1@t" });
    expect(novo.squads.filter((s) => s.slug === origem.slug)).toEqual([doBanco]);
    expect(recipeBySlug(novo, doBanco.recipeSlug)).toBe(receita);
    // A receita compartilhada da fixture não é tocada (D-2).
    expect(recipeBySlug(novo, origem.recipeSlug)).toBe(receitaCompartilhada);
    expect(novo.versaoDoBancoPorSquad[origem.slug]).toBe("1@t");
  });

  it("hydrate da MESMA versão é no-op: o salvo na aba sobrevive; versão nova o substitui (D-4)", () => {
    const origem = estado.squads[0];
    const receita = recipeBySlug(estado, origem.recipeSlug)!;
    const hidratado = studioReducer(estado, { type: "squad/hydrate", squad: origem, recipe: receita, versao: "1@t" });
    const salvo = studioReducer(hidratado, {
      type: "squad/update",
      squad: { ...origem, name: "Editado na aba" },
      savedAt: "2026-09-25T10:00:00.000Z",
    });
    const mesma = studioReducer(salvo, { type: "squad/hydrate", squad: origem, recipe: receita, versao: "1@t" });
    expect(mesma).toBe(salvo);
    const nova = studioReducer(salvo, { type: "squad/hydrate", squad: origem, recipe: receita, versao: "2@u" });
    expect(squadBySlug(nova, origem.slug)?.name).toBe(origem.name);
    expect(nova.savedAtBySquad[origem.slug]).toBeUndefined();
  });

  it("publish: vira published e anexa a revisão no TOPO do histórico", () => {
    const rev1 = { corpusHash: "a1", createdAt: "2026-09-01T10:00:00Z", fileCount: 132 };
    const rev2 = { corpusHash: "b2", createdAt: "2026-09-01T14:00:00Z", fileCount: 132 };
    let novo = studioReducer(estado, { type: "squad/publish", slug: origem.slug, revision: rev1 });
    novo = studioReducer(novo, { type: "squad/publish", slug: origem.slug, revision: rev2 });
    expect(squadBySlug(novo, origem.slug)!.lifecycle).toBe("published");
    expect(novo.revisionsBySquad[origem.slug].map((r) => r.corpusHash)).toEqual(["b2", "a1"]);
  });

  it("squad/unpublish: volta a rascunho e mantém o histórico de revisões", () => {
    const rev = { corpusHash: "a1", createdAt: "2026-09-01T10:00:00Z", fileCount: 132 };
    let novo = studioReducer(estado, { type: "squad/publish", slug: origem.slug, revision: rev });
    novo = studioReducer(novo, { type: "squad/unpublish", slug: origem.slug });
    expect(squadBySlug(novo, origem.slug)!.lifecycle).toBe("draft");
    expect(novo.revisionsBySquad[origem.slug]).toHaveLength(1);
  });

  it("agent/remove: tira só o agente que o painel criou; o do git fica", () => {
    const doGit = estado.agents[0];
    const novo: StudioAgent = {
      ...doGit,
      slug: "agente-novo",
      name: "",
      methodBindings: [],
      dossierBindings: [],
    };
    const criado = studioReducer(estado, { type: "agent/create", agent: novo });
    expect(agentBySlug(criado, "agente-novo")).not.toBeNull();

    const semNovo = studioReducer(criado, { type: "agent/remove", slug: "agente-novo" });
    expect(agentBySlug(semNovo, "agente-novo")).toBeNull();

    const tentativa = studioReducer(semNovo, { type: "agent/remove", slug: doGit.slug });
    expect(agentBySlug(tentativa, doGit.slug)).not.toBeNull();
  });

  it("agent/update: grava com origin='panel'", () => {
    const agente = estado.agents[0];
    const novo = studioReducer(estado, {
      type: "agent/update",
      agent: { ...agente, description: "lente revista" },
    });
    const salvo = agentBySlug(novo, agente.slug)!;
    expect(salvo.description).toBe("lente revista");
    expect(salvo.origin).toBe("panel");
  });
});

describe("recipe/create — duplicar um processo como novo", () => {
  it("a cópia entra no store e a colisão de slug não sobrescreve", () => {
    const estado = estadoInicial();
    const original = estado.recipes[0];
    const slug = uniqueRecipeSlug(estado, original.slug);
    expect(slug).toBe(`${original.slug}-copia`);

    const novo = studioReducer(estado, {
      type: "recipe/create",
      recipe: { ...original, slug, name: "cópia" },
    });
    expect(recipeBySlug(novo, slug)?.name).toBe("cópia");
    expect(recipeBySlug(novo, original.slug)).toBe(original);

    // Segunda cópia do mesmo original: o slug avança, o store não perde a primeira.
    expect(uniqueRecipeSlug(novo, original.slug)).toBe(`${original.slug}-copia-2`);
    const repetido = studioReducer(novo, {
      type: "recipe/create",
      recipe: { ...original, slug, name: "outra" },
    });
    expect(recipeBySlug(repetido, slug)?.name).toBe("cópia");
  });
});

describe("squad/create — a folha em branco", () => {
  const branco = () => {
    const estado = estadoInicial();
    const slug = freeSquadSlug(estado, "squad-novo");
    return {
      estado,
      slug,
      acao: {
        type: "squad/create" as const,
        recipe: {
          slug: `${slug}-receita`,
          name: "",
          backbone: "",
          readoutTemplate: null,
          roles: [],
          phases: [],
        },
        squad: {
          slug,
          name: "",
          recipeSlug: `${slug}-receita`,
          description: "",
          language: "pt-BR",
          orchestratorTitle: "",
          lifecycle: "draft" as const,
          origin: "panel" as const,
          synthesizerAgent: null,
          qualityGate: {
            enabled: null,
            rubric: null,
            grounding: null,
            judgeModel: null,
            samples: null,
          },
          context: "",
          posture: [],
          rationale: {},
          members: [],
        },
      },
    };
  };

  it("o squad novo nasce COM RECEITA PRÓPRIA — sem ela o compor não abre", () => {
    const { estado, slug, acao } = branco();
    const depois = studioReducer(estado, acao);
    const criado = squadBySlug(depois, slug)!;
    expect(criado).toBeTruthy();
    // A receita existe no estado, e é só dele: mexer nela não atinge ninguém.
    expect(recipeBySlug(depois, criado.recipeSlug)).toBeTruthy();
    expect(squadsUsingRecipe(depois, criado.recipeSlug)).toHaveLength(1);
  });

  it("nasce rascunho do painel e VAZIO — inclusive o gate em tri-estado nulo", () => {
    const { estado, slug, acao } = branco();
    const criado = squadBySlug(studioReducer(estado, acao), slug)!;
    expect(criado.lifecycle).toBe("draft");
    expect(criado.origin).toBe("panel");
    expect(criado.name).toBe("");
    expect(criado.members).toHaveLength(0);
    expect(criado.posture).toHaveLength(0);
    // `null` é "não declarada", que NÃO é `false` (desligada). O tri-estado
    // sobrevive à criação — achatar aqui inventaria bloco no export.
    expect(criado.qualityGate.enabled).toBeNull();
  });

  it("o slug livre não sufixa cópia e não colide com o que já existe", () => {
    const estado = estadoInicial();
    expect(freeSquadSlug(estado, "squad-novo")).toBe("squad-novo");
    const { acao } = branco();
    const depois = studioReducer(estado, acao);
    expect(freeSquadSlug(depois, "squad-novo")).toBe("squad-novo-2");
    const existente = estado.squads[0].slug;
    expect(freeSquadSlug(estado, existente)).not.toBe(existente);
  });
});

describe("seletores", () => {
  const estado = estadoInicial();

  it("squadBySlug/recipeBySlug resolvem e devolvem null para desconhecido", () => {
    const squad = estado.squads[0];
    expect(squadBySlug(estado, squad.slug)).toBe(squad);
    expect(recipeBySlug(estado, squad.recipeSlug)).not.toBeNull();
    expect(squadBySlug(estado, "nope")).toBeNull();
    expect(recipeBySlug(estado, "nope")).toBeNull();
  });

  it("squadsUsingAgent acha os squads que escalam o agente (IdCard)", () => {
    const membro = estado.squads[0].members[0];
    const usos = squadsUsingAgent(estado, membro.agentSlug);
    expect(usos.length).toBeGreaterThan(0);
    expect(usos.some((s) => s.slug === estado.squads[0].slug)).toBe(true);
  });

  it("squadsUsingRecipe lista o co-uso da receita (aviso do publicar)", () => {
    const receita = estado.squads[0].recipeSlug;
    const usos = squadsUsingRecipe(estado, receita);
    expect(usos.every((s) => s.recipeSlug === receita)).toBe(true);
    expect(usos.length).toBeGreaterThan(0);
  });

  it("uniqueSquadSlug nunca colide, mesmo em cópias sucessivas", () => {
    const base = estado.squads[0].slug;
    const primeiro = uniqueSquadSlug(estado, base);
    expect(primeiro).toBe(`${base}-copia`);
    const comCopia = studioReducer(estado, {
      type: "squad/duplicate",
      sourceSlug: base,
      newSlug: primeiro,
      name: "Cópia",
    });
    expect(uniqueSquadSlug(comCopia, base)).toBe(`${base}-copia-2`);
  });
});

describe("StudioProvider", () => {
  function MostraContagem() {
    const { state } = useStudioStore();
    return <div data-testid="n">{state.squads.length}</div>;
  }

  it("semeia da fixture real", () => {
    render(
      <StudioProvider>
        <MostraContagem />
      </StudioProvider>,
    );
    const corpus = loadStudioCorpus();
    expect(screen.getByTestId("n").textContent).toBe(String(corpus.squads.length));
  });

  it("useStudioStore fora do provider falha nomeando o provider", () => {
    expect(() => render(<MostraContagem />)).toThrow(/StudioProvider/);
  });
});


/* ── O acervo de dossiês, semeado pela ROTA ─────────────────────────────────── */

function dossieDeTeste(over: Partial<StudioDossier> = {}): StudioDossier {
  return {
    slug: "open-finance",
    name: "Open Finance",
    description: "",
    origin: "panel",
    updatedAt: "2026-09-20T10:00:00",
    slices: [
      {
        slice: "Pix",
        filename: "01-pix.md",
        ordinal: 1,
        size: 120,
        updatedAt: "2026-09-20T10:00:00",
        sources: [],
      },
    ],
    ...over,
  };
}

describe("agents/loaded", () => {
  const vazio: StudioState = { ...estadoInicial(), agents: [], agentesCarregados: false };
  const agenteDeTeste = (over: Partial<StudioAgent> = {}): StudioAgent => ({
    ...estadoInicial().agents[0],
    slug: "ana-costa",
    name: "Ana Costa",
    ...over,
  });

  it("SUBSTITUI a coleção — a rota é a autoridade", () => {
    /* Mesclar deixaria na tela um agente que o servidor já arquivou: ele sumiria da
       resposta e continuaria na árvore até alguém dar F5. */
    const com = studioReducer(vazio, {
      type: "agents/loaded",
      agents: [agenteDeTeste(), agenteDeTeste({ slug: "bruno", name: "Bruno" })],
    });
    const depois = studioReducer(com, {
      type: "agents/loaded",
      agents: [agenteDeTeste()],
    });
    expect(depois.agents.map((a) => a.slug)).toEqual(["ana-costa"]);
  });

  it("levanta a flag — e acervo vazio NÃO é acervo por chegar", () => {
    /* A distinção é o ponto da flag: sem ela, "o cliente não tem agente" e "a listagem
       ainda está a caminho" seriam o mesmo estado, e a validação do compor acusaria
       assento órfão enquanto a rota não respondesse. */
    expect(vazio.agentesCarregados).toBe(false);
    const depois = studioReducer(vazio, { type: "agents/loaded", agents: [] });
    expect(depois.agentesCarregados).toBe(true);
    expect(depois.agents).toEqual([]);
  });
});

describe("dossiers/loaded", () => {
  const vazio: StudioState = { ...estadoInicial(), dossiers: [] };

  it("SUBSTITUI a coleção — a rota é a autoridade", () => {
    /* Mesclar deixaria na tela um dossiê que o servidor já arquivou: ele sumiria da
       resposta e continuaria na árvore até alguém dar F5. */
    const com = studioReducer(vazio, {
      type: "dossiers/loaded",
      dossiers: [dossieDeTeste(), dossieDeTeste({ slug: "b", name: "B" })],
    });
    const depois = studioReducer(com, {
      type: "dossiers/loaded",
      dossiers: [dossieDeTeste()],
    });
    expect(depois.dossiers.map((d) => d.slug)).toEqual(["open-finance"]);
  });

  it("o corpo já carregado SOBREVIVE à recarga", () => {
    /* Sem isto, arquivar um documento qualquer (que recarrega o acervo) esvaziaria o
       painel do documento ABERTO ao lado: a listagem não traz `body`, então o campo
       voltaria `undefined` e a tela perderia o texto que estava mostrando. */
    const comCorpo = studioReducer(vazio, {
      type: "dossiers/loaded",
      dossiers: [dossieDeTeste()],
    });
    const carregado = studioReducer(comCorpo, {
      type: "slice/body-loaded",
      dossierSlug: "open-finance",
      filename: "01-pix.md",
      body: "# Pix",
    });

    const recarregado = studioReducer(carregado, {
      type: "dossiers/loaded",
      dossiers: [dossieDeTeste()],
    });

    expect(recarregado.dossiers[0].slices[0].body).toBe("# Pix");
  });

  it("mas NÃO sobrevive quando a versão mudou", () => {
    // Mostrar o texto antigo sob o carimbo novo é pior do que buscá-lo de novo.
    const carregado = studioReducer(
      studioReducer(vazio, { type: "dossiers/loaded", dossiers: [dossieDeTeste()] }),
      {
        type: "slice/body-loaded",
        dossierSlug: "open-finance",
        filename: "01-pix.md",
        body: "# Pix",
      },
    );

    const outraVersao = dossieDeTeste();
    outraVersao.slices[0].updatedAt = "2026-09-21T11:00:00";
    const recarregado = studioReducer(carregado, {
      type: "dossiers/loaded",
      dossiers: [outraVersao],
    });

    expect(recarregado.dossiers[0].slices[0].body).toBeUndefined();
  });
});

describe("slice/body-loaded", () => {
  const comAcervo = studioReducer(
    { ...estadoInicial(), dossiers: [] },
    { type: "dossiers/loaded", dossiers: [dossieDeTeste()] },
  );

  it("preenche SÓ o corpo, preservando size e updatedAt", () => {
    // A resposta de corpo não carrega os dois; reescrever a slice inteira os perderia.
    const depois = studioReducer(comAcervo, {
      type: "slice/body-loaded",
      dossierSlug: "open-finance",
      filename: "01-pix.md",
      body: "# Pix",
    });
    const slice = depois.dossiers[0].slices[0];
    expect(slice.body).toBe("# Pix");
    expect(slice.size).toBe(120);
    expect(slice.updatedAt).toBe("2026-09-20T10:00:00");
  });

  it("dossiê que não está no acervo não cria linha nova", () => {
    const depois = studioReducer(comAcervo, {
      type: "slice/body-loaded",
      dossierSlug: "nao-existe",
      filename: "x.md",
      body: "y",
    });
    expect(depois).toBe(comAcervo);
  });
});

describe("o seed NÃO traz dossiês", () => {
  it("nasce vazio — quem semeia é a rota, não a fixture", () => {
    /* Semear da fixture faria a tela piscar o acervo do repositório antes de o do
       banco chegar — e os dois divergem assim que alguém cria um dossiê pelo painel. */
    function MostraDossies() {
      const { state } = useStudioStore();
      return <div data-testid="d">{state.dossiers.length}</div>;
    }
    render(
      <StudioProvider>
        <MostraDossies />
      </StudioProvider>,
    );
    expect(screen.getByTestId("d").textContent).toBe("0");
  });

  it("a fixture continua VALIDANDO dossiers — o contrato é com o gerador", () => {
    expect(loadStudioCorpus().dossiers.length).toBeGreaterThan(0);
  });
});

/* O arquivo do Squad Studio (porte do `a65fdb4` da flint-squads). */
describe("o arquivo de squads", () => {
  const arquivo = (slug: string, noBanco: boolean): ArquivoDoSquad => ({
    slug,
    name: slug,
    description: "",
    archivedAt: "2026-10-07T12:00:00Z",
    noBanco,
  });

  it("arquivar marca e não tira da loja; a lista ativa filtra pela marca", () => {
    const inicio = estadoInicial();
    const alvo = inicio.squads[0].slug;
    const depois = studioReducer(inicio, { type: "squad/archive", arquivo: arquivo(alvo, true) });
    expect(depois.squads).toHaveLength(inicio.squads.length);
    expect(semArquivados(depois.squads, depois).map((s) => s.slug)).not.toContain(alvo);
    expect(depois.revisaoDoArquivo).toBe(inicio.revisaoDoArquivo + 1);
    const restaurado = studioReducer(depois, { type: "squad/restore", slug: alvo });
    expect(semArquivados(restaurado.squads, restaurado)).toHaveLength(inicio.squads.length);
  });

  it("a lista do banco substitui os do banco e mantém os que só a aba arquivou", () => {
    let estado = studioReducer(estadoInicial(), {
      type: "squad/archive",
      arquivo: arquivo("so-da-aba", false),
    });
    estado = studioReducer(estado, { type: "squad/archive", arquivo: arquivo("restaurado-fora", true) });
    estado = studioReducer(estado, {
      type: "arquivados/loaded",
      arquivados: [arquivo("do-banco", true)],
    });
    expect(Object.keys(estado.arquivados).sort()).toEqual(["do-banco", "so-da-aba"]);
  });

  it("excluir tira o squad da loja, esconde o slug e leva a receita que só ele usava", () => {
    const inicio = estadoInicial();
    const proprio = inicio.squads.find(
      (s) => inicio.squads.filter((o) => o.recipeSlug === s.recipeSlug).length === 1,
    )!;
    let estado = studioReducer(inicio, {
      type: "squad/archive",
      arquivo: arquivo(proprio.slug, false),
    });
    estado = studioReducer(estado, { type: "squad/remove", slug: proprio.slug });
    expect(estado.squads.some((s) => s.slug === proprio.slug)).toBe(false);
    expect(estado.recipes.some((r) => r.slug === proprio.recipeSlug)).toBe(false);
    expect(estado.arquivados).toEqual({});
    expect(estado.squadsExcluidos).toEqual({ [proprio.slug]: true });
    /* A lista do banco lida antes da exclusão não o traz de volta. */
    estado = studioReducer(estado, {
      type: "arquivados/loaded",
      arquivados: [arquivo(proprio.slug, true)],
    });
    expect(estado.arquivados).toEqual({});
  });

  it("excluir esquece a versão hidratada e o salvo do slug, que volta ao acervo", () => {
    const inicio = estadoInicial();
    const alvo = inicio.squads[0];
    let estado: StudioState = {
      ...inicio,
      versaoDoBancoPorSquad: { [alvo.slug]: "1" },
      savedAtBySquad: { [alvo.slug]: "2026-10-07T10:00:00Z" },
    };
    estado = studioReducer(estado, { type: "squad/archive", arquivo: arquivo(alvo.slug, true) });
    estado = studioReducer(estado, { type: "squad/remove", slug: alvo.slug });
    expect(estado.versaoDoBancoPorSquad).toEqual({});
    expect(estado.savedAtBySquad).toEqual({});
  });

  it("os arquivados que só o banco conhece entram na lista da aba, montados do arquivo", () => {
    const inicio = estadoInicial();
    let estado = studioReducer(inicio, {
      type: "squad/archive",
      arquivo: arquivo(inicio.squads[0].slug, true),
    });
    estado = studioReducer(estado, {
      type: "arquivados/loaded",
      arquivados: [
        arquivo(inicio.squads[0].slug, true),
        { ...arquivo("so-no-banco", true), name: "Só no banco" },
      ],
    });
    const lista = soArquivados(estado.squads, estado.arquivados);
    expect(lista.map((s) => s.slug).sort()).toEqual([inicio.squads[0].slug, "so-no-banco"].sort());
    expect(lista.find((s) => s.slug === "so-no-banco")).toMatchObject({
      name: "Só no banco",
      members: [],
    });
  });
});

describe("o arquivo de agentes", () => {
  const arquivo = (slug: string, noBanco = true): ArquivoDoAgente => ({
    slug,
    name: slug,
    description: "",
    archivedAt: "2026-10-15T12:00:00Z",
    noBanco,
  });

  it("arquivar esconde, restaurar devolve, excluir esconde de vez", () => {
    let estado = studioReducer(estadoInicial(), { type: "agent/archive", arquivo: arquivo("ana") });
    expect(agenteVisivel(estado, "ana")).toBe(false);
    estado = studioReducer(estado, { type: "agent/restore", slug: "ana" });
    expect(agenteVisivel(estado, "ana")).toBe(true);
    estado = studioReducer(estado, { type: "agent/archive", arquivo: arquivo("ana") });
    estado = studioReducer(estado, { type: "agent/purge", slug: "ana" });
    expect(estado.agentesArquivados).toEqual({});
    expect(agenteVisivel(estado, "ana")).toBe(false);
  });

  it("a lista do banco não devolve o excluído e mantém os que só a aba arquivou", () => {
    let estado = studioReducer(estadoInicial(), {
      type: "agent/archive",
      arquivo: arquivo("da-aba", false),
    });
    estado = studioReducer(estado, { type: "agent/archive", arquivo: arquivo("excluido") });
    estado = studioReducer(estado, { type: "agent/purge", slug: "excluido" });
    estado = studioReducer(estado, {
      type: "agentes-arquivados/loaded",
      arquivados: [arquivo("excluido"), arquivo("do-banco")],
    });
    expect(Object.keys(estado.agentesArquivados).sort()).toEqual(["da-aba", "do-banco"]);
  });
});
