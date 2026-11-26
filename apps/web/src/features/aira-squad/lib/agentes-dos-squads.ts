/**
 * A aba Agentes da biblioteca mostra os agentes dos squads que a aba Squads mostra
 * (19/10). Com um cliente escolhido, um agente que nenhum squad dele usa não é dele,
 * e até aqui a aba listava o corpus inteiro (`/squad/catalog/profiles`) com qualquer
 * cliente, e nada quando a rota caía, mesmo com os squads em tela.
 *
 * A aba é só da MJV (`canSeeMjvSections`), e os dois perfis dela chegam aqui com
 * fontes diferentes: quem não autora (o mjv-member) pelos squads da vitrine
 * (`librarySquads`), o autor pelos da loja recortados pelo cliente escolhido
 * (`AgentesDosSquadsDoAutor`). A regra é uma só.
 */

import type { Expert, ExpertSquad } from "../types";

/** Quem senta nos squads: os membros e o lead (a vitrine o põe nos dois). O squad
    recém-criado no dialog pode chegar sem `members`, e o `strict` está desligado. */
export function membrosDosSquads(
  squads: readonly Pick<ExpertSquad, "members" | "leadId">[],
): Set<string> {
  const ids = new Set<string>();
  for (const squad of squads) {
    for (const m of squad.members ?? []) ids.add(m.expertId);
    if (squad.leadId) ids.add(squad.leadId);
  }
  return ids;
}

/**
 * Os agentes do `pool` que sentam em algum squad, na ordem do pool. Os criados
 * nesta sessão entram mesmo sem squad: sumir com o agente que acabou de ser criado
 * leria como falha do Criar.
 */
export function agentesDosSquads(
  pool: readonly Expert[],
  membros: ReadonlySet<string>,
  criadosAqui: readonly Expert[] = [],
): Expert[] {
  const dosSquads = pool.filter((a) => membros.has(a.id));
  const listados = new Set(dosSquads.map((a) => a.id));
  return [...dosSquads, ...criadosAqui.filter((a) => !listados.has(a.id))];
}
