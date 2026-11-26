/**
 * O segundo nível do squad aberto na aba Squads do Studio: a `ColunaDoAberto` tem as
 * vistas do squad (Squad · Processos · Entregável, `NavegacaoDoSquad`, as mesmas da aba
 * do cliente desde 23/10) e, embaixo, o grupo **Clientes**, a mesma peça da sidebar do
 * Settings (`GrupoDeClientes`), com os clientes que usam o squad. A linha do cliente não se clica nem abre conteúdo: a
 * única ação dela é a lixeira, que desassocia (23/10). Até então o cliente aceso
 * trocava a ficha por "O contexto de <cliente> neste squad mora na aba dele" e um
 * "Abrir em <cliente>", um desvio que só apontava para outra tela; o contexto do
 * cliente segue tendo casa só na aba dele (spec 2026-10-19 §5.6).
 *
 * Até 24/09 a coluna tinha também Perfil e os agentes com o repertório que o squad
 * aciona. Perfil repetia a trilha, e o repertório era um espelho só de leitura de
 * Métodos e Dossiês; os clientes apareciam duas vezes, aqui e nas tags da ficha.
 */

import { GrupoDeClientes, type ClienteDoGrupo } from "@/components/shared/GrupoDeClientes";
import { useIsMjvAdmin } from "@/providers/AuthProvider";
import { AudienceBadge } from "../../components/AudienceBadge";
import { ColunaDoAberto } from "../../components/Moldura";
import { useSquadAudience } from "../../lib/use-squad-audience";
import type { StudioSquad } from "../lib/studio-types";
import { NavegacaoDoSquad, type VistaDoSquad } from "../shelf/VistasDoSquad";

export function ColunaDoSquad({
  squad,
  clientes,
  vista,
  onVista,
}: {
  squad: StudioSquad;
  /** Os clientes que usam este squad. */
  clientes: ClienteDoGrupo[];
  vista: VistaDoSquad;
  onVista: (vista: VistaDoSquad) => void;
}) {
  const isAdmin = useIsMjvAdmin();
  const { audienceOf, setAudience } = useSquadAudience();
  /* Só o squad do corpus associa pelo `PUT`; a cópia em rascunho guarda a audiência na
     loja, e nem o botão nem a lixeira aparecem (o `AudienceBadge` também não se desenha
     para quem não edita). */
  const slugDoCorpus = squad.audience ? null : squad.slug;
  /* Desassociar grava na hora, como o menu. Com "Todos os clientes" a lista é a de
     todos, e tirar um deixa a associação explícita com os demais. */
  const desassociar =
    isAdmin && slugDoCorpus
      ? (id: string) => {
          const atual = audienceOf(slugDoCorpus);
          const ids = atual?.allClients ? clientes.map((c) => c.id) : (atual?.tenantIds ?? []);
          void setAudience(slugDoCorpus, { allClients: false, tenantIds: ids.filter((t) => t !== id) });
        }
      : undefined;

  return (
    <ColunaDoAberto label={squad.name}>
      {/* As vistas do squad no topo, as mesmas da aba do cliente (23/10); os clientes
          que o usam embaixo. */}
      <div className="mb-4">
        <NavegacaoDoSquad vista={vista} onVista={onVista} />
      </div>
      {/* O Associar a clientes ocupa a largura da coluna, acima do rótulo: um "+"
          sozinho não dizia o que adiciona, e o rótulo nomeia a lista, não o botão. */}
      <GrupoDeClientes
        label="Clientes associados"
        clientes={clientes}
        selecionado={null}
        onRemover={desassociar}
        antesDoRotulo={
          slugDoCorpus && (
            <div className="mb-3 flex flex-col gap-1.5">
              <AudienceBadge slug={slugDoCorpus} variant="button" className="w-full" />
            </div>
          )
        }
        vazio={<p className="px-2 py-1 text-xs text-muted-foreground">Nenhum cliente associado.</p>}
      />
    </ColunaDoAberto>
  );
}
