/**
 * As duas portas da mesa dizem o que cada agente vale para o entregável
 * (23/09): o Trocar avisa o que se perde e põe quem repõe no topo; o
 * Adicionar assento diz, em cada linha, o que o agente traz.
 *
 * Sobre a fixture real (o Comitê de Oportunidades, cujo template mostra sete
 * componentes de método), com o esperado calculado pela MESMA lib que a tela
 * lê — o teste fixa o contrato entre lib e tela, não um nome de componente
 * que a próxima regeneração da fixture pode mudar.
 */

import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import {
  componentesMostrados,
  componentesQueSoEleTraz,
  componentesQueTraz,
  listarNomes,
} from "../../lib/agentes-e-componentes";
import { loadModulosCorpus } from "../../lib/modulos";
import { loadStudioCorpus } from "../../lib/studio-fixture";
import { StudioProvider } from "../../lib/studio-store";
import type { StudioRecipe, StudioSquad } from "../../lib/studio-types";
import { CastSection } from "./CastSection";

const corpus = loadStudioCorpus();
const modulos = loadModulosCorpus();
const comite = corpus.squads.find((s) => s.slug === "opportunity-committee")!;
const receita = corpus.recipes.find((r) => r.slug === comite.recipeSlug)!;
const template = receita.readoutTemplate;
const nomeDe = (slug: string) => corpus.agents.find((a) => a.slug === slug)!.name;

/* Quem, saindo, deixa componente sem ninguém — a fixture tem pelo menos um. */
const soEle = comite.members
  .map((m) => ({ m, perdidos: componentesQueSoEleTraz(comite, template, corpus.agents, modulos, m.agentSlug) }))
  .find((x) => x.perdidos.length > 0)!;
/* E quem, saindo, não tira nada — o componente tem outro dono na mesa. */
const semPerda = comite.members.find(
  (m) => componentesQueSoEleTraz(comite, template, corpus.agents, modulos, m.agentSlug).length === 0,
)!;

let ultimo: StudioSquad = comite;

function Harness() {
  const [squad, setSquad] = useState<StudioSquad>(comite);
  ultimo = squad;
  return (
    <CastSection
      squad={squad}
      roles={receita.roles}
      agents={corpus.agents}
      dossiers={corpus.dossiers}
      phases={receita.phases}
      template={template}
      orchestratorTitle={squad.orchestratorTitle}
      onChange={(u) => setSquad((s) => u(s))}
      onChangeRecipe={() => {}}
    />
  );
}

function abrir() {
  return render(
    <StudioProvider>
      <Harness />
    </StudioProvider>,
  );
}

const linhaDo = (nome: string) => screen.getByText(nome).closest("tr")!;

async function abrirTrocar(agentSlug: string) {
  const user = userEvent.setup();
  await user.click(within(linhaDo(nomeDe(agentSlug))).getByRole("button", { name: "Substituir" }));
  return { user, dialog: await screen.findByRole("dialog") };
}

describe("Trocar agente — o que se perde e quem repõe", () => {
  it("avisa os componentes que ficam sem ninguém, e só eles", async () => {
    expect(soEle).toBeDefined();
    abrir();
    const { dialog } = await abrirTrocar(soEle.m.agentSlug);
    const nomes = listarNomes(soEle.perdidos.map((m) => m.nome));
    const verbo = soEle.perdidos.length === 1 ? "fica" : "ficam";
    expect(within(dialog).getByText(`Sem ${nomeDe(soEle.m.agentSlug)}, ${nomes} ${verbo} sem ninguém.`)).toBeInTheDocument();
  });

  it("sem perda, não há aviso", async () => {
    expect(semPerda).toBeDefined();
    abrir();
    const { dialog } = await abrirTrocar(semPerda.agentSlug);
    expect(within(dialog).queryByText(/sem ninguém\./)).not.toBeInTheDocument();
  });

  it("quem repõe o que se perde vem no topo, com 'Repõe' na linha", async () => {
    abrir();
    const { dialog } = await abrirTrocar(soEle.m.agentSlug);
    const perdidos = soEle.perdidos.map((m) => m.slug);
    const repoem = corpus.agents.filter(
      (a) => a.slug !== soEle.m.agentSlug && componentesQueTraz(a, perdidos, modulos).length > 0,
    );
    expect(repoem.length).toBeGreaterThan(0);
    const linhas = within(dialog).getAllByRole("listitem");
    for (let i = 0; i < repoem.length; i++) {
      expect(within(linhas[i]).getByText(/^Repõe /)).toBeInTheDocument();
    }
    /* A primeira depois deles não repõe. */
    if (linhas.length > repoem.length) {
      expect(within(linhas[repoem.length]).queryByText(/^Repõe /)).not.toBeInTheDocument();
    }
  });

  it("escolher na lista acende a linha e habilita o Substituir, que troca o assento", async () => {
    abrir();
    const { user, dialog } = await abrirTrocar(soEle.m.agentSlug);
    const confirmar = within(dialog).getByRole("button", { name: "Substituir" });
    expect(confirmar).toBeDisabled();
    const [primeira] = within(dialog).getAllByRole("listitem");
    const botao = within(primeira).getByRole("button");
    await user.click(botao);
    expect(botao).toHaveAttribute("aria-current", "true");
    await user.click(confirmar);
    const nomeEscolhido = within(primeira).getByText(/./, { selector: "span.text-sm" }).textContent;
    const escolhido = corpus.agents.find((a) => a.name === nomeEscolhido)!;
    const membro = ultimo.members.find((m) => m.role === soEle.m.role)!;
    expect(membro.agentSlug).toBe(escolhido.slug);
  });
});

describe("Adicionar assento — o que cada agente traz", () => {
  it("a linha diz os componentes deste entregável que o agente traz", async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(screen.getByRole("button", { name: "Adicionar assento" }));
    const dialog = await screen.findByRole("dialog");
    const mostrados = componentesMostrados(comite, template, modulos);
    const naMesa = new Set(comite.members.map((m) => m.agentSlug));
    const comAlgo = corpus.agents.find(
      (a) => !naMesa.has(a.slug) && componentesQueTraz(a, mostrados, modulos).length > 0,
    )!;
    expect(comAlgo).toBeDefined();
    const linha = within(dialog).getByText(comAlgo.name).closest("li")!;
    expect(
      within(linha).getByText(`Traz ${listarNomes(componentesQueTraz(comAlgo, mostrados, modulos).map((m) => m.nome))}`),
    ).toBeInTheDocument();
  });
});

/* Daily de 22/10: o Remover deixava a linha "Assento vago", que parecia
   obrigatória. Tirar o último agente de um assento tira o assento. */
describe("Remover — o assento que esvazia sai junto", () => {
  const sozinho = comite.members.find(
    (m) => comite.members.filter((o) => o.role === m.role).length === 1,
  )!;

  function HarnessComProcesso() {
    const [squad, setSquad] = useState<StudioSquad>(comite);
    const [processo, setProcesso] = useState<StudioRecipe>(receita);
    return (
      <CastSection
        squad={squad}
        roles={processo.roles}
        agents={corpus.agents}
        dossiers={corpus.dossiers}
        phases={processo.phases}
        template={template}
        orchestratorTitle={squad.orchestratorTitle}
        onChange={(u) => setSquad((s) => u(s))}
        onChangeRecipe={(u) => setProcesso((r) => u(r))}
      />
    );
  }

  it("sem linha vaga depois de remover quem sentava sozinho", async () => {
    const user = userEvent.setup();
    render(
      <StudioProvider>
        <HarnessComProcesso />
      </StudioProvider>,
    );
    const linha = document.querySelector(`[data-role="${sozinho.role}"]`) as HTMLElement;
    await user.click(within(linha).getByRole("button", { name: "Remover" }));
    expect(screen.queryByText("Assento vago")).not.toBeInTheDocument();
    expect(document.querySelector(`[data-role="${sozinho.role}"]`)).toBeNull();
  });
});
