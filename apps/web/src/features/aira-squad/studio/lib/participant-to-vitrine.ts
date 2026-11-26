/**
 * Os itens de `GET /squad/v1/participants` nos tipos que a vitrine do Estúdio já desenha:
 * `Expert` para agente, `PersonaMember` para persona.
 *
 * Nenhum card novo por causa da rota nova: quem se adapta é o dado, aqui, em funções puras.
 * O agente passa pelo MESMO caminho da lista de `/squad/v1/agents` (`agenteDoCracha` →
 * `studioAgentToExpert`), e a persona pelo mesmo `PersonaMember` que a sub-aba Personas usa.
 */

import type { Expert } from "../../types";
import type { PersonaMember } from "../../lib/persona-profile";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import type { PersonaProfile } from "@/features/users/types";

import { agenteDoCracha } from "./agent-ficha-v3";
import type { ParticipanteAgenteV3, ParticipantePersonaV3 } from "./participants-api";
import type { StudioAgent } from "./studio-types";
import { studioAgentToExpert, type MetodoNomeado } from "./studio-to-vitrine";

/* Reexportado, e não reescrito: a barra de grupos da aba Personas já sai dele
   (`AgentsExplorer`), e ele serve igual para os membros que `personaParaMembro` monta. */
export { gruposDasPersonas } from "../../lib/persona-profile";

/**
 * Agente da lista de participantes → expert da vitrine, com o card IGUAL ao de hoje.
 *
 * Só duas traduções de fio: `group` chega como objeto (`{id: null, label}`) e o crachá o
 * guarda como texto, e os traços chegam como `tags`. O resto é `agenteDoCracha`, o mesmo de
 * `use-studio-agents`, e é isso que faz o card não depender de qual rota o trouxe (R-6).
 * `skills` sai vazio sem `catalogo`, como já sai hoje.
 *
 * O repertório NÃO vem nesta rota: `doAcervo` é o agente que o acervo já conhece (a ficha
 * de `GET /squad/v1/agents/{slug}`, que sempre traz métodos e dossiês) e empresta os
 * vínculos dele. Sem isto o painel da aba Agentes mostrava todo agente sem método (23/10).
 */
export function agenteParaExpert(
  p: ParticipanteAgenteV3,
  catalogo?: readonly MetodoNomeado[],
  doAcervo?: Pick<StudioAgent, "methodBindings"> &
    Partial<Pick<StudioAgent, "dossierBindings">> | null,
): Expert {
  const cracha = agenteDoCracha({
    slug: p.slug,
    name: p.name,
    archetype: p.archetype,
    description: p.description,
    avatar_url: p.avatar_url,
    group: p.group?.label ?? null,
    traits: p.tags,
  });
  const agente = doAcervo
    ? {
        ...cracha,
        methodBindings: doAcervo.methodBindings,
        dossierBindings: doAcervo.dossierBindings ?? cracha.dossierBindings,
      }
    : cracha;
  return studioAgentToExpert(agente, catalogo);
}

/* A view do squad só lista persona COM grupo (inner join), então isto não deveria aparecer.
   quebrada. */
const SEM_GRUPO: PersonaGroup = { id: "", label: "", description: "" };

/**
 * Persona da lista de participantes → o `PersonaMember` que card, trilha e busca leem.
 *
 * ⚠ **O perfil é PARCIAL, e o cast é deliberado** (F3 do design). A lista só traz a
 * demografia do card: `id`, `nome`, `sexo`, `idade`, `profissao` e `cidade`. O
 * `PersonaProfile` completo (narrativa, personalidade, axiomas…) chega no clique, pela rota
 * do personas (`usePersonasDoGrupo`). Quem desenha o perfil INTEIRO, como o
 * `PersonaUserPreview`, deve usar o perfil completo e tratar este como provisório.
 *
 * `sexo ← genero`: o avatar (`personaAvatarSrc`) sai de `nome`, `sexo` e `idade`, e com os
 * mesmos três é o mesmo avatar que a rota do personas gera hoje. Idade desconhecida vira
 * `NaN`, e não `0`: o avatar cai na faixa adulta, e um texto que a mostre fica visivelmente
 * errado, em vez de dizer "0 anos" como se fosse fato.
 */
export function personaParaMembro(p: ParticipantePersonaV3): PersonaMember {
  const group: PersonaGroup = p.group
    ? { id: p.group.id ?? "", label: p.group.label, description: p.group.description ?? "" }
    : SEM_GRUPO;
  const d = p.demographics;
  const user = {
    id: p.id,
    clusterId: group.id || undefined,
    nome: p.name,
    sexo: d.genero ?? "",
    idade: d.idade ?? Number.NaN,
    profissao: d.profissao ?? "",
    cidade: d.cidade ?? "",
  } as PersonaProfile;
  return { user, group };
}
