import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SquadExplorerModal } from "./SquadExplorerModal";
import type { Expert, ExpertSkill, ExpertSquad } from "../types";
import type { Audience } from "@/lib/audience";

/* A seção "Clientes que usam" recebe a audiência por prop (quem monta a ficha sabe a
   fonte: loja ou mapa da API) e lê os nomes do `useTenants`, que exige o
   TenantsProvider; a suíte não o monta. O gatilho "Associar a clientes" lê o papel
   do AuthProvider e grava pelo `useSquadAudience`: aqui é sempre a MJV-admin. */
const gravar = vi.hoisted(() => vi.fn());
vi.mock("@/features/tenants/hooks/use-tenants", () => ({
  useTenants: () => ({
    tenants: [
      { id: "t-bradesco", name: "Bradesco" },
      { id: "t-itau", name: "Itaú" },
    ],
  }),
}));
vi.mock("@/providers/AuthProvider", () => ({
  useIsMJV: () => true,
  useIsMjvAdmin: () => true,
}));
vi.mock("../lib/use-squad-audience", () => ({
  useSquadAudience: () => ({
    audienceOf: (): Audience | undefined => undefined,
    setAudience: gravar,
    loading: false,
  }),
}));

/**
 * A ficha do time em dois níveis. O que estes testes fixam é a promessa que o
 * `SquadInfoDialog` não fazia: o primeiro nível responde O QUE o time entrega e POR
 * QUANTAS fases ele passa, e a lateral troca o painel sem fechar o modal.
 *
 * As duas seções derivadas (`deliverable`, `phases`) são OPCIONAIS no `ExpertSquad`:
 * quem vem do JSON da vitrine ou do catálogo do seed não as tem. O par de testes de
 * ausência existe porque o modo de falha aqui não é erro de tela — é a ficha inventar
 * uma seção vazia e o cliente ler "este time não entrega nada".
 */

const skill = (id: string, name: string): ExpertSkill => ({
  id,
  name,
  description: `Descrição de ${name}`,
  icon: "analysis",
  files: [],
  folders: [],
});

const expert = (id: string, name: string, skills: ExpertSkill[] = []): Expert => ({
  id,
  name,
  role: `Lente de ${name}`,
  description: `O que ${name} faz na mesa.`,
  traits: [],
  sexo: "Feminino",
  idade: 30,
  tone: "blue",
  skills,
});

const LEAD = expert("analisador", "Analisador de Padrões", [
  skill("affinity-diagram", "Diagrama de afinidade"),
  skill("people-connections-map", "Mapa de conexões"),
]);
const CRITICO = expert("avaliador", "Avaliador Crítico", [skill("risk-matrix", "Matriz de riscos")]);
const EXPERTS = [LEAD, CRITICO];

const SQUAD: ExpertSquad = {
  id: "comite",
  name: "Comitê de Oportunidades",
  mission: "Qualifica e prioriza oportunidades no setor financeiro.",
  leadId: LEAD.id,
  leadTitle: "Facilitador Estratégico",
  members: [
    { expertId: LEAD.id, skillIds: ["affinity-diagram"] },
    { expertId: CRITICO.id, skillIds: ["risk-matrix"] },
  ],
  deliverable: {
    form: "readout-opportunity-committee",
    modules: [
      { slug: "veredito-do-comite", name: "Veredito do comitê" },
      { slug: "matriz-de-priorizacao", name: "Matriz de priorização" },
    ],
  },
  phases: [
    { id: "f0", name: "Setup & Enquadramento", primitive: "frame-challenge" },
    { id: "f1", name: "Priorização", primitive: "converge-decision-matrix" },
  ],
  keywords: [],
};

function abrir(squad: ExpertSquad = SQUAD) {
  return render(
    <SquadExplorerModal open onOpenChange={() => {}} squad={squad} experts={EXPERTS} />,
  );
}

describe("SquadExplorerModal — primeiro nível", () => {
  it("a lateral nasce aberta, como a lista da aba Agentes", () => {
    abrir();

    /* Aberta = o rótulo do botão diz "Recolher" (14/09; antes nascia recolhida). A
       contagem e os nomes continuam no DOM nos dois estados (a animação é de
       opacidade), então o que se fixa é o botão. */
    expect(screen.getByRole("button", { name: "Recolher" })).toBeInTheDocument();
  });

  it("a linha do agente é a mínima: rosto e nome, sem o papel embaixo", () => {
    abrir();
    const lateral = screen.getByRole("complementary", { name: /resumo e agentes do squad/i });

    expect(within(lateral).getByRole("button", { name: CRITICO.name })).toBeInTheDocument();
    expect(within(lateral).queryByText(CRITICO.role)).not.toBeInTheDocument();
    expect(within(lateral).queryByText(SQUAD.leadTitle!)).not.toBeInTheDocument();
  });

  it("o resumo abre com o entregável, o processo e a mesa", () => {
    abrir();
    const modal = screen.getByRole("dialog");

    expect(within(modal).getByText("Veredito do comitê")).toBeInTheDocument();
    expect(within(modal).getByText("Matriz de priorização")).toBeInTheDocument();
    expect(within(modal).getByText("Setup & Enquadramento")).toBeInTheDocument();
    expect(within(modal).getByText("Priorização")).toBeInTheDocument();
    expect(within(modal).getByText(SQUAD.mission)).toBeInTheDocument();
  });

  /* A seção existe só com `audience` (a ficha da MJV); o cliente, que só vê o que é
     seu, não a tem. Uma tag por cliente, com o NOME; a todos é "Todos os clientes";
     sem ninguém, uma frase. */
  it("com audiência, a seção Clientes que usam nomeia cada cliente", () => {
    render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        audience={{ tenantIds: ["t-bradesco", "t-itau"], allClients: false }}
      />,
    );
    const secao = screen.getByText("Clientes que usam").closest("section")!;
    expect(within(secao).getByText("Bradesco")).toBeInTheDocument();
    expect(within(secao).getByText("Itaú")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /associar a clientes/i })).toBeNull();
  });

  /* Cada cliente é um chip com X (23/09): tirar o chip desassocia o cliente, e o que
     se grava é a lista sem ele, no squad original. Sem `audienceSlug` (cópia em
     rascunho) o chip é só leitura. */
  it("o X do chip desassocia o cliente, e só onde a audiência se grava", async () => {
    const user = userEvent.setup();
    gravar.mockClear();
    const { unmount } = render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        audience={{ tenantIds: ["t-bradesco", "t-itau"], allClients: false }}
        audienceSlug="comite"
      />,
    );
    await user.click(screen.getByRole("button", { name: "Remover Itaú" }));
    // Rascunho: o chip sai da tela, nada grava, e o Cancelar o devolve.
    expect(screen.queryByText("Itaú")).not.toBeInTheDocument();
    expect(gravar).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByText("Itaú")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Remover Itaú" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(gravar).toHaveBeenCalledWith("comite", { allClients: false, tenantIds: ["t-bradesco"] });
    unmount();

    render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        audience={{ tenantIds: ["t-bradesco"], allClients: false }}
      />,
    );
    expect(screen.getByText("Bradesco")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remover Bradesco" })).toBeNull();
  });

  it("a todos diz Todos os clientes; sem ninguém, uma frase; sem audiência, nada", () => {
    const { unmount } = render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        audience={{ tenantIds: [], allClients: true }}
      />,
    );
    expect(screen.getByText("Todos os clientes")).toBeInTheDocument();
    unmount();

    const { unmount: fechar } = render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        audience={{ tenantIds: [], allClients: false }}
      />,
    );
    expect(screen.getByText("Nenhum cliente associado.")).toBeInTheDocument();
    fechar();

    abrir();
    expect(screen.queryByText("Clientes que usam")).not.toBeInTheDocument();
  });

  /* Com `audienceSlug` (squad do corpus, MJV-admin) o rótulo ganha o gatilho, e a
     lista inteira se grava no squad original: dar acesso não é duplicar (22/09).
     Desde 23/09 marcar é rascunho: o cabeçalho vira "Cancelar · Salvar", e só o
     Salvar grava. */
  it("com audienceSlug, Associar a clientes marca em rascunho e o Salvar grava a lista", async () => {
    const user = userEvent.setup();
    gravar.mockClear();
    render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        audience={{ tenantIds: [], allClients: false }}
        audienceSlug="opportunity-committee"
      />,
    );
    await user.click(screen.getByRole("button", { name: /associar a clientes/i }));
    await user.click(await screen.findByRole("menuitemcheckbox", { name: "Bradesco" }));
    await user.keyboard("{Escape}");
    expect(gravar).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Duplicar" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(gravar).toHaveBeenCalledWith("opportunity-committee", {
      tenantIds: ["t-bradesco"],
      allClients: false,
    });
  });

  /* Desde 19/10 o contexto do cliente mora na aba dele no Studio (spec
     2026-10-19 §5.6): a tag não abre editor nenhum na ficha, avisa quem monta. */
  it("a tag do cliente leva à aba do cliente, e a ficha não edita mais a camada", async () => {
    const user = userEvent.setup();
    const abrir = vi.fn();
    render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        audience={{ tenantIds: ["t-bradesco"], allClients: false }}
        audienceSlug="opportunity-committee"
        onAbrirContexto={abrir}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Bradesco" }));
    expect(abrir).toHaveBeenCalledWith("t-bradesco");
    expect(screen.queryByText("Bradesco neste squad")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Adicionar documento" })).not.toBeInTheDocument();
  });

  it("sem quem abra o contexto, a tag é só texto", () => {
    render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        audience={{ tenantIds: ["t-bradesco"], allClients: false }}
        audienceSlug="opportunity-committee"
      />,
    );
    expect(screen.getByText("Bradesco")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Bradesco" })).not.toBeInTheDocument();
  });

  it("a ficha não tem mais o toggle nem Editar diretrizes", () => {
    render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        audience={{ tenantIds: ["t-bradesco"], allClients: false }}
        audienceSlug="opportunity-committee"
      />,
    );
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar diretrizes" })).not.toBeInTheDocument();
  });

  it("a fase mostra a forma de interação em ícone e por extenso, não o slug", () => {
    /* O desenho é o `formaIcon`, o mesmo da fila de fases do Workflows (21/09):
       a ficha e o plano dizem o mesmo dado com o mesmo glifo, e o nome fica ao
       lado dele. O nome é a FAMÍLIA do PRD, o vocabulário da tela desde 04/09 —
       nunca o slug da primitiva, que é endereço. A triagem (`frame-challenge`)
       diz "Triagem" desde 15/09: ela roda só com o orquestrador, e "Em paralelo"
       não acontece. */
    abrir();

    expect(screen.getByText("Triagem").parentElement!.querySelector("svg")).toBeInTheDocument();
    expect(screen.getByText("Convergir").parentElement!.querySelector("svg")).toBeInTheDocument();
    expect(screen.queryByText("Em paralelo, sem se ver")).not.toBeInTheDocument();
    expect(screen.queryByText("converge-decision-matrix")).not.toBeInTheDocument();
  });

  /* O entregável são os cards da aba Entregável, só leitura e sem rodapé (23/09):
     o template primeiro, com o que ele entrega, e um card por componente. */
  it("o entregável é o card do template e um card por componente, sem clique", () => {
    abrir();
    const secao = screen.getByText("Entregável").closest("section")!;

    expect(within(secao).getByText("Mapa de oportunidades")).toBeInTheDocument();
    expect(within(secao).getByText(/Veredito, plano de ação e riscos/)).toBeInTheDocument();
    expect(within(secao).getByText("Veredito do comitê")).toBeInTheDocument();
    expect(within(secao).getByText("Matriz de priorização")).toBeInTheDocument();
    expect(within(secao).queryAllByRole("button")).toHaveLength(0);
  });

  it("o nome do time aparece uma vez só, no topo", () => {
    abrir();

    expect(screen.getAllByText(SQUAD.name)).toHaveLength(1);
  });

  it("sem entregável e sem processo, as seções não são desenhadas", () => {
    const { deliverable: _d, phases: _p, ...semDerivados } = SQUAD;
    abrir(semDerivados);

    expect(screen.queryByText("Entregável")).not.toBeInTheDocument();
    expect(screen.queryByText("Processo")).not.toBeInTheDocument();
    /* A mesa não depende de rota nenhuma: ela sai do `members`, que toda fonte tem.
       Sem rótulo "Mesa" (24/09), quem prova que a seção renderizou é o SEGUNDO
       texto com o nome do agente: a lateral já mostra um (o `<button>` da
       `LinhaDeAgente`) e o `<h3>` do card da mesa soma o outro. Não é
       `getAllByRole("button")`: o card da mesa é um `<div data-slot="card">`
       com `cursor-pointer`, não um `<button>`. */
    expect(screen.getAllByText(CRITICO.name)).toHaveLength(2);
  });

  /* Sem componentes a seção mostra só o card do template (23/09): a frase "não
     escolheu componentes" saiu. */
  /* Com o entregável desenhado (o Studio passa o bloco 4 do Workflows), o card do
     template vira botão e abre um diálogo com ele (23/09). */
  it("o card do template abre o entregável desenhado num diálogo", async () => {
    const user = userEvent.setup();
    render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        entregavelDesenhado={<div data-testid="bloco-4" />}
      />,
    );
    expect(screen.queryByTestId("bloco-4")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Ver o entregável Mapa de oportunidades" }));
    expect(await screen.findByTestId("bloco-4")).toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Mapa de oportunidades" })).toBeInTheDocument();
  });

  it("com template e nenhum componente escolhido, a seção mostra só o template", () => {
    abrir({ ...SQUAD, deliverable: { form: "readout-opportunity-committee", modules: [] } });

    expect(screen.getByText("Mapa de oportunidades")).toBeInTheDocument();
    expect(screen.queryByText(/não escolheu componentes/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Veredito do comitê")).not.toBeInTheDocument();
  });

  it("sem forma declarada, a ficha diz que a entrega é o texto da síntese", () => {
    abrir({ ...SQUAD, deliverable: { form: "", modules: [] } });

    expect(screen.getByText(/texto da síntese/i)).toBeInTheDocument();
  });
});

describe("SquadExplorerModal — navegação lateral", () => {
  it("clicar num agente da lateral troca o painel pelo perfil dele", async () => {
    const user = userEvent.setup();
    abrir();

    await user.click(screen.getByRole("button", { name: CRITICO.name }));

    /* O perfil do `AgentCard variant="detail"`: descrição e a seção Métodos com a
       habilidade ESCOPADA no time (a do lead não vem junto). */
    expect(screen.getByText(CRITICO.description)).toBeInTheDocument();
    expect(screen.getByText("Matriz de riscos")).toBeInTheDocument();
    expect(screen.queryByText("Mapa de conexões")).not.toBeInTheDocument();
    /* Trocou o painel, não fechou o modal. */
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("o método fora do time não entra no perfil, mesmo estando no card do agente", async () => {
    const user = userEvent.setup();
    abrir();

    await user.click(screen.getByRole("button", { name: LEAD.name }));

    expect(screen.getByText("Diagrama de afinidade")).toBeInTheDocument();
    expect(screen.queryByText("Mapa de conexões")).not.toBeInTheDocument();
  });

  it("Resumo volta do perfil para o primeiro nível", async () => {
    const user = userEvent.setup();
    abrir();

    await user.click(screen.getByRole("button", { name: CRITICO.name }));
    await user.click(screen.getByRole("button", { name: "Resumo" }));

    expect(screen.getByText("Veredito do comitê")).toBeInTheDocument();
    expect(screen.queryByText(CRITICO.description)).not.toBeInTheDocument();
  });

  it("clicar num card da mesa abre o mesmo perfil da lateral", async () => {
    const user = userEvent.setup();
    abrir();

    /* Dois alvos com o nome do agente: a linha da lateral e o card da seção Mesa. O
       card é o segundo, na ordem do DOM. */
    const alvos = screen.getAllByRole("button", { name: new RegExp(CRITICO.name) });
    await user.click(alvos[alvos.length - 1]);

    expect(screen.getByText(CRITICO.description)).toBeInTheDocument();
  });

  it("a contagem da lateral conta o lead que não está no elenco", () => {
    /* O orquestrador sintético do corpus é `leadId` SEM linha em `members`, e
       `squadExpertIds` lê só `members`: sem o lead entrar à parte, ele sumia da ficha
       do time que conduz. Medido ao escrever este teste. */
    const forasteiro = expert("orch:comite", "Facilitador Estratégico");
    render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={{ ...SQUAD, leadId: forasteiro.id }}
        experts={[...EXPERTS, forasteiro]}
      />,
    );

    expect(screen.getByText("3 agentes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: forasteiro.name })).toBeInTheDocument();
  });
});

describe("SquadExplorerModal — rodapé", () => {
  it("sem onUseSquad não há rodapé de ação", () => {
    abrir();

    expect(screen.queryByRole("button", { name: /executar/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /fechar$/i })).not.toBeInTheDocument();
  });

  it("quem autora ganha Abrir no Squad Studio e Duplicar no rodapé, sem Executar", async () => {
    const user = userEvent.setup();
    const abrirNoEstudio = vi.fn();
    const duplicar = vi.fn();
    render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        onOpenInStudio={abrirNoEstudio}
        onDuplicate={duplicar}
      />,
    );
    expect(screen.queryByRole("button", { name: /executar/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Abrir no Squad Studio" }));
    expect(abrirNoEstudio).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "Duplicar" }));
    expect(duplicar).toHaveBeenCalledTimes(1);
  });

  it("Alternar time só aparece quando há para onde alternar", () => {
    const { rerender } = render(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        onUseSquad={() => {}}
      />,
    );
    expect(screen.queryByRole("button", { name: /alternar time/i })).not.toBeInTheDocument();

    rerender(
      <SquadExplorerModal
        open
        onOpenChange={() => {}}
        squad={SQUAD}
        experts={EXPERTS}
        onUseSquad={() => {}}
        onSwitchSquad={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: /alternar time/i })).toBeInTheDocument();
  });
});
