import { useCallback, useMemo } from "react";
import {
  abasDoEntregavel,
  adicionarAba,
  dependentesEscolhidos,
  escolherModulo,
  gravarAbas,
  modulosDasAbas,
  moverModulo,
  removerAba,
  renomearAba,
  tirarModulo,
  tirarModulos,
} from "../lib/deliverable-tabs";
import { fasesQueAlimentam, modulosDisponiveis, type ModulosCorpus } from "../lib/modulos";
import type {
  StudioAgent,
  StudioDeliverableTab,
  StudioRecipe,
  StudioSquad,
} from "../lib/studio-types";
import { templateDoSquad } from "../lib/templates";
import type { EstruturaProps } from "./DeliverableStructure";

/** O que a Estrutura editável precisa para gravar: os componentes que ainda
    cabem e as ações sobre as abas. */
export type EdicaoDaEstrutura = Pick<
  EstruturaProps,
  | "disponiveis"
  | "onRenomearAba"
  | "onAdicionarAba"
  | "onRemoverAba"
  | "onTirarModulo"
  | "onTirarModulos"
  | "dependentesDe"
  | "fasesQueAlimentam"
  | "onEscolherModulo"
  | "onMoverModulo"
>;

/**
 * A edição da Estrutura do entregável do squad, a mesma em dois lugares: a
 * aba Entregável do Squad Studio (o template em uso) e o bloco 4 do plano.
 * Tudo grava pelo `gravarAbas`, que reescreve `deliverableTabs` e a lista
 * plana `deliverableModules` juntas, porque o motor lê só a lista.
 *
 * `squad` nulo é o Squad Studio sem squad aberto: não há o que editar, e as
 * listas saem vazias.
 */
export function useEdicaoDaEstrutura({
  squad,
  recipe,
  agents,
  corpus,
  onChangeSquad,
  componentesDoBanco = null,
  gera,
}: {
  squad: StudioSquad | null;
  recipe: StudioRecipe | null;
  agents: readonly StudioAgent[];
  corpus: ModulosCorpus;
  onChangeSquad: (updater: (atual: StudioSquad) => StudioSquad) => void;
  /** Os componentes publicados no banco (29/10): fora deles nada entra nos Disponíveis.
      `null` = a lista não chegou, e nada é filtrado. */
  componentesDoBanco?: ReadonlySet<string> | null;
  /** O `gera` dos métodos como o banco o tem (29/10); ausente, o da fixture. */
  gera?: Record<string, string[]>;
}) {
  const template = squad ? templateDoSquad(squad, recipe) : null;
  /* O nome, o cabeçalho e as abas são do squad (29/10): o template só vale sem
     declaração. `nome` nulo é o genérico do template (`nomeDoTemplate`). */
  const { nome, cabecalho, abas } = useMemo(
    () =>
      squad
        ? abasDoEntregavel(squad, template, corpus)
        : { nome: null, cabecalho: null, abas: [] as StudioDeliverableTab[], herdadoDaForma: false },
    [squad, template, corpus],
  );
  const escolhidos = useMemo(() => new Set(modulosDasAbas(cabecalho, abas)), [cabecalho, abas]);
  const disponiveis = useMemo(
    () =>
      squad
        ? modulosDisponiveis(squad, template, agents, corpus, { gera, noBanco: componentesDoBanco }).filter(
            (d) => !escolhidos.has(d.modulo.slug),
          )
        : [],
    [squad, template, agents, corpus, escolhidos, gera, componentesDoBanco],
  );

  const gravar = useCallback(
    (novas: StudioDeliverableTab[]) => onChangeSquad((atual) => gravarAbas(atual, cabecalho, novas)),
    [onChangeSquad, cabecalho],
  );

  /* Adicionar traz o que o componente requer, mas só o que o squad alcança: o
     resto não teria quem o preenchesse, e o editor não oferece o que não existe. */
  const alcancaveis = new Set(disponiveis.map((d) => d.modulo.slug));

  const edicao: EdicaoDaEstrutura = {
    disponiveis,
    dependentesDe: (slug) => dependentesEscolhidos(abas, slug, corpus),
    fasesQueAlimentam: (slug) =>
      recipe ? fasesQueAlimentam(recipe, slug).map((f) => f.spec?.name || f.phaseId) : [],
    onRenomearAba: (value, label) => gravar(renomearAba(abas, value, label)),
    onAdicionarAba: (label) => {
      const novas = adicionarAba(abas, label);
      gravar(novas);
      return novas[novas.length - 1].value;
    },
    onRemoverAba: (value) => gravar(removerAba(abas, value)),
    onTirarModulo: (slug) => gravar(tirarModulo(abas, slug)),
    onTirarModulos: (slugs) => gravar(tirarModulos(abas, slugs)),
    onEscolherModulo: (value, slug) =>
      gravar(escolherModulo(abas, value, slug, { corpus, disponiveis: alcancaveis })),
    onMoverModulo: (slug, para, antesDe) => gravar(moverModulo(abas, slug, para, antesDe)),
  };

  return { template, nome, cabecalho, abas, escolhidos, edicao };
}
