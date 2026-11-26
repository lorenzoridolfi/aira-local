import { buscaNaWebPorPadrao } from "../compose/sections/BuscaNaWebDoSquad";
import { comBuscaNaWeb } from "../compose/sections/BuscaNaWebToggle";
import type {
  StudioAgent,
  StudioMethod,
  StudioPhase,
  StudioRecipe,
  StudioSquad,
  StudioSquadMember,
} from "../lib/studio-types";
import { abasDoEntregavel, gravarAbas, recortarAbas } from "../lib/deliverable-tabs";
import { loadModulosCorpus, modulosDisponiveis } from "../lib/modulos";
import { receitaDoSquad } from "../lib/squad-ficha-v3";
import { copiarProcesso } from "../lib/studio-store";
import { templateDoSquad, usarTemplate } from "../lib/templates";
import { comValidacaoSugerida } from "../lib/validacao-humana";
import type { PropostaDeProcesso, SquadProposal } from "./proposal";
import { ID_ENTREGAVEL, idDaFase, idDoAssento } from "./propostos";

type Completar = Extract<PropostaDeProcesso, { tipo: "completar" }>;

/**
 * O modo `completar` (AD-49): os assentos vagos do processo voltam à mesa com o
 * agente proposto, e cada um volta às fases em que o processo de origem o punha.
 * Nada sai: membros, papéis, fases e entregável que já estavam ficam como estão.
 *
 * Lê o rascunho de AGORA: o papel que ganhou agente durante a espera não é
 * preenchido de novo, e a fase que saiu na espera não volta.
 */
function completarAMesa(
  proposta: SquadProposal,
  processo: Completar,
  squad: StudioSquad,
  recipe: StudioRecipe,
): { squad: StudioSquad; recipe: StudioRecipe; agentesNovos: StudioAgent[]; propostos: string[] } {
  const ocupados = new Set(squad.members.map((m) => m.role));
  const elenco = proposta.elenco.filter((a) => !ocupados.has(a.roleId));
  const entram = new Set(elenco.map((a) => a.roleId));
  const temPapel = new Set(recipe.roles.map((r) => r.roleId));
  const roles = [
    ...recipe.roles,
    ...processo.roles
      .filter((r) => entram.has(r.roleId) && !temPapel.has(r.roleId))
      .map((r, i) => ({ ...r, ordinal: recipe.roles.length + i })),
  ];
  const phases = recipe.phases.map((fase) => {
    const { participants } = fase.spec;
    const novos = (processo.fases[fase.phaseId] ?? []).filter(
      (id) => entram.has(id) && !participants.includes(id),
    );
    if (novos.length === 0 || participants.includes("all")) return fase;
    return { ...fase, spec: { ...fase.spec, participants: [...participants, ...novos] } };
  });
  const members: StudioSquadMember[] = [
    ...squad.members,
    ...elenco.map((a, i) => ({
      role: a.roleId,
      agentSlug: a.agente.tipo === "acervo" ? a.agente.slug : a.agente.draft.slug,
      dossierSlug: null,
      ordinal: squad.members.length + i,
    })),
  ];
  const rationale: Record<string, string> = { ...squad.rationale };
  for (const a of elenco) rationale[a.roleId] = a.motivo;
  return {
    squad: { ...squad, members, rationale },
    recipe: { ...recipe, roles, phases },
    agentesNovos: elenco.flatMap((a) => (a.agente.tipo === "novo" ? [a.agente.draft] : [])),
    propostos: [...entram].map(idDoAssento),
  };
}

/**
 * A proposta vira rascunho. Pura: quem chama grava o par em UM passo do
 * desfazer (`draft.set`) e cria `agentesNovos` no store antes, para o assento
 * apontar para alguém que existe (a revisão acusa agente inexistente como
 * erro).
 *
 * A mesa é substituída INTEIRA, e o processo também: a proposta é uma
 * composição coerente entre si (decisão de 2026-09-08, "versão completa"),
 * não um complemento do que estava. Os motivos vão para o `rationale`, que
 * já tem leitor (`RationaleHint`) e chega ao manifesto.
 *
 * Com o `acervo` (23/09), a fase do processo NOVO nasce com a validação humana
 * ligada quando alguém dela pode aplicar um método que pede o usuário
 * (`comValidacaoSugerida`). É o preset de quem nasce: não sobrescreve nada, e
 * o processo existente não é tocado, porque a fase dele já tem resposta.
 */
export function aplicarProposta(
  proposta: SquadProposal,
  squad: StudioSquad,
  recipe: StudioRecipe,
  recipes: readonly StudioRecipe[],
  acervo?: { agents: readonly StudioAgent[]; methods: readonly StudioMethod[] },
): { squad: StudioSquad; recipe: StudioRecipe; agentesNovos: StudioAgent[]; propostos: string[] } {
  if (proposta.processo.tipo === "completar") {
    return completarAMesa(proposta, proposta.processo, squad, recipe);
  }
  const agentesNovos = proposta.elenco.flatMap((a) =>
    a.agente.tipo === "novo" ? [a.agente.draft] : [],
  );
  const members: StudioSquadMember[] = proposta.elenco.map((a, i) => ({
    role: a.roleId,
    agentSlug: a.agente.tipo === "acervo" ? a.agente.slug : a.agente.draft.slug,
    dossierSlug: null,
    ordinal: i,
  }));
  const rationale: Record<string, string> = { ...squad.rationale };
  for (const a of proposta.elenco) rationale[a.roleId] = a.motivo;
  const propostos = [...new Set(proposta.elenco.map((a) => idDoAssento(a.roleId)))];

  const { processo } = proposta;
  let novaReceita: StudioRecipe;
  if (processo.tipo === "existente") {
    const existente = recipes.find((r) => r.slug === processo.recipeSlug);
    if (!existente) throw new Error(`processo proposto não existe: ${processo.recipeSlug}`);
    /* Uma cópia na receita própria, como a troca de processo do bloco 3: a
       proposta que apontava para o processo do acervo deixava o squad editando o
       dos outros. */
    novaReceita = copiarProcesso(existente, receitaDoSquad(squad.slug));
    rationale.processo = processo.motivo;
  } else {
    /* Os agentes novos entram na conta: o assento deles aponta para um draft
       que ainda não está no acervo, mas o repertório já está no draft. */
    const agentes = acervo ? [...acervo.agents, ...agentesNovos] : null;
    /* O padrão de busca na web do squad (`leitura_padrao.web`, 21/10) vale para a
       fase proposta como vale para a criada no modal: é fase nova, e nasce
       buscando quando o squad pede. Só liga; nunca desliga o que a proposta
       trouxe. */
    const comWeb = (spec: StudioPhase["spec"]) =>
      buscaNaWebPorPadrao(squad) ? comBuscaNaWeb(spec, true) : spec;
    const phases = agentes
      ? processo.phases.map((p) => ({
          ...p,
          spec: comWeb(comValidacaoSugerida(p.spec, members, agentes, acervo!.methods)),
        }))
      : processo.phases.map((p) => ({ ...p, spec: comWeb(p.spec) }));
    novaReceita = {
      ...recipe,
      slug: receitaDoSquad(squad.slug),
      origem: null,
      roles: processo.roles,
      phases,
    };
    for (const p of processo.phases) propostos.push(idDaFase(p.phaseId));
  }

  let novoSquad: StudioSquad = { ...squad, recipeSlug: novaReceita.slug, members, rationale };
  /* O template vem antes dos componentes: `usarTemplate` copia a estrutura do template
     para o squad (29/10), e a escolha proposta recorta a cópia em seguida. O corpus dos
     módulos é a mesma fixture que todo o Studio lê. */
  const corpus = loadModulosCorpus();
  let escolha = proposta.entregavel.modulos;
  /* A cópia do template recortada: a aba que esvaziou sai (as abas próprias do squad, numa
     proposta sem template, ficam como estão). */
  let recortouOTemplate = false;
  if (proposta.entregavel.template) {
    novoSquad = usarTemplate(novoSquad, proposta.entregavel.template, corpus);
    /* A estrutura é recortada ao que o elenco entrega, com a regra da revisão: componente
       de método fica só se alguém da mesa o traz; os outros, que o template mostra, ficam.
       Vale para a cópia do template (proposta sem escolha, 01/11) e para a escolha do
       compositor, que desde 02/11 traz os componentes do template e não sabe quais são de
       método (o banco não tem o `gera`). Sem isso a revisão recusava publicar. */
    if (acervo) {
      const agentes = [...acervo.agents, ...agentesNovos];
      const disponiveis = new Set(
        modulosDisponiveis(novoSquad, proposta.entregavel.template, agentes, corpus).map((d) => d.modulo.slug),
      );
      const entrega = (slug: string) => corpus.modulos[slug]?.origem !== "metodo" || disponiveis.has(slug);
      const daEscolha = escolha.filter(entrega);
      if (daEscolha.length > 0) {
        if (daEscolha.length < escolha.length) {
          escolha = daEscolha;
          recortouOTemplate = true;
        }
      } else {
        /* Sem escolha, ou com uma que o recorte esvaziou: vale a cópia do template, recortada. */
        const copiados = novoSquad.deliverableModules;
        const daCopia = copiados.filter(entrega);
        if (escolha.length > 0 || daCopia.length < copiados.length) {
          escolha = daCopia;
          recortouOTemplate = true;
        }
      }
    }
  }
  if (escolha.length > 0) {
    /* A escolha recorta as abas que o squad tem: as copiadas do template proposto, ou as
       dele mesmo quando a proposta não traz template (as abas próprias ficam; só o que
       está dentro delas muda). Sem aba nenhuma, vale a lista plana, como antes. */
    const template = templateDoSquad(novoSquad, novaReceita);
    const { cabecalho, abas } = abasDoEntregavel(
      { ...novoSquad, deliverableModules: escolha },
      template,
      corpus,
    );
    const recortadas = recortarAbas(abas, escolha, cabecalho);
    const finais = recortouOTemplate ? recortadas.filter((aba) => aba.modulos.length > 0) : recortadas;
    novoSquad =
      abas.length > 0
        ? gravarAbas(novoSquad, cabecalho, finais)
        : { ...novoSquad, deliverableModules: escolha };
    rationale.entregavel = proposta.entregavel.motivo;
    propostos.push(ID_ENTREGAVEL);
  }
  return { squad: novoSquad, recipe: novaReceita, agentesNovos, propostos };
}

/** O que o diálogo lista antes de substituir. Nomes, não slugs: é gente. */
export function diffDaProposta(
  proposta: SquadProposal,
  squad: StudioSquad,
  recipe: StudioRecipe,
  agents: readonly StudioAgent[],
  recipes: readonly StudioRecipe[],
): { sai: string[]; entra: string[]; fasesAntes: number; fasesDepois: number } {
  const nome = (slug: string) => agents.find((a) => a.slug === slug)?.name ?? slug;
  const slugProposto = (a: SquadProposal["elenco"][number]) =>
    a.agente.tipo === "acervo" ? a.agente.slug : a.agente.draft.slug;
  const entraSlugs = new Set(proposta.elenco.map(slugProposto));
  const saiSlugs = new Set(squad.members.map((m) => m.agentSlug));
  const sai = [...saiSlugs].filter((s) => !entraSlugs.has(s)).map(nome);
  const entra = proposta.elenco
    .filter((a) => !saiSlugs.has(slugProposto(a)))
    .map((a) => (a.agente.tipo === "acervo" ? nome(a.agente.slug) : a.agente.draft.name));
  const { processo } = proposta;
  const fasesDepois =
    processo.tipo === "novo"
      ? processo.phases.length
      : processo.tipo === "completar"
        ? recipe.phases.length
        : (recipes.find((r) => r.slug === processo.recipeSlug)?.phases.length ?? 0);
  return { sai, entra, fasesAntes: recipe.phases.length, fasesDepois };
}
