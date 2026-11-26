import type { AgentDraft } from "../../components/use-edicao-do-agente";
import { comPerspectiva } from "./agent-persona";
import type { StudioAgent, StudioMethod } from "./studio-types";

/**
 * O agente da loja com o que a ficha devolveu no Salvar (o `AgentDraft`): o que o
 * `agent/update` grava. Era o corpo do `onSaveAgent` da aba Agentes do compor; saiu
 * para cá em 23/10 porque a aba Agentes do cliente grava o mesmo agente, na cópia dele
 * (`lib/copia-do-cliente.ts`), e as duas telas não podem montar o card de dois jeitos.
 *
 * O vínculo que já existia é PRESERVADO: `purpose` e `modes` dizem por que aquele
 * agente usa aquele método e em que modo, e nada disso passa pela ficha. Reconstruí-los
 * do zero apagaria texto autorado à mão por causa de uma reordenação. O método novo
 * entra com os modos do próprio card e sem propósito.
 */
export function agenteComRascunho(
  doCorpus: StudioAgent,
  rascunho: AgentDraft,
  metodos: readonly StudioMethod[],
): StudioAgent {
  const vinculoPorSlug = new Map(doCorpus.methodBindings.map((b) => [b.methodSlug, b]));
  const metodoPorSlug = new Map(metodos.map((m) => [m.slug, m]));
  return {
    ...doCorpus,
    name: rascunho.name,
    description: rascunho.description,
    /* O avatar da biblioteca (16/09): a loja o guarda, e `comAutoriaDoCorpus` o põe por
       cima do que a API serviu. */
    ...(rascunho.avatarUrl ? { avatarUrl: rascunho.avatarUrl } : {}),
    /* A CLASSE volta pela ficha (16/09), e o corpus a guarda no arquétipo, de onde o
       `kind` sai. Stakeholder grava `stakeholder`; especialista mantém o arquétipo que
       já tinha (Pensador, Avaliador e Sintetizador seguem no corpus, fora da tela) e só
       vira `expert` quando deixa de ser stakeholder. */
    archetype:
      rascunho.kind === "stakeholder"
        ? "stakeholder"
        : doCorpus.archetype === "stakeholder"
          ? "expert"
          : doCorpus.archetype,
    /* O ponto de vista e o raciocínio voltam para as seções do card, e a prosa ao redor
       não se mexe. */
    persona: rascunho.perspective ? comPerspectiva(doCorpus.persona, rascunho.perspective) : doCorpus.persona,
    /* Os modos marcados na coluna (22/10) valem sobre os do vínculo; método sem
       marcação guarda os que já tinha. */
    methodBindings: rascunho.methodSlugs.map((slug, i) => {
      const vinculo = vinculoPorSlug.get(slug) ?? {
        methodSlug: slug,
        purpose: "",
        modes: metodoPorSlug.get(slug)?.modes ?? [],
      };
      const modos = rascunho.methodModes?.[slug];
      return { ...vinculo, ...(modos ? { modes: modos } : {}), ordinal: i };
    }),
    /* Os documentos marcados na coluna (22/10). O `purpose` do dossiê que já estava no
       repertório se preserva, como o do método. */
    dossierBindings: rascunho.dossiers
      ? rascunho.dossiers.map((v, i) => ({
          purpose: doCorpus.dossierBindings.find((b) => b.dossierSlug === v.dossierSlug)?.purpose ?? "",
          dossierSlug: v.dossierSlug,
          files: v.files,
          ordinal: i,
        }))
      : doCorpus.dossierBindings,
  };
}
