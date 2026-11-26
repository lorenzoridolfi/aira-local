import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { Archive, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@aira/ui/components/button";
import { CatalogCreateCard, CatalogGrid } from "@aira/ui/components/catalog-card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { cn } from "@/lib/utils";
import { useCanManageSquad } from "@/providers/app-role";
import { ColunaDoAberto, Moldura, SOB_A_TRILHA, Trilha, type Passo } from "../../components/Moldura";
import { studioPath } from "../studio-routes";
import { SquadCard } from "../../components/SquadCard";
import { useCorpusAgents } from "../../lib/corpus-agents";
import { plural } from "../../lib/readout";
import { useSquadAudience } from "../../lib/use-squad-audience";
import { useStudioStore } from "../lib/studio-store";
import type { StudioSquad } from "../lib/studio-types";
import { expertsParaFicha, studioSquadToExpertSquad } from "../lib/studio-to-vitrine";
import { useSquadsDaAbaDoCliente } from "./use-visao-do-cliente";
import {
  acoesDoSquad,
  ArvoreDeSquads,
  ITEM_DO_MENU,
  type GestosDoSquad,
} from "../shelf/ArvoreDeSquads";
import { NavegacaoDoSquad, rotuloDaVista, type VistaDoSquad } from "../shelf/VistasDoSquad";
import { FichaDoSquadParaOCliente } from "./FichaDoSquadParaOCliente";

/**
 * A seção **Squads** da aba do cliente (spec 2026-10-19 §10.1): a mesma anatomia da aba
 * Squads do Studio, só com os squads **associados** ao cliente (`soOsDele`; o Geral,
 * que ele também roda, fica no acervo). A coluna é a da aba Squads (`ArvoreDeSquads`,
 * 20/10), com o mesmo ⋮ e mais o Desassociar; a grade são os `SquadCard`, com o card
 * fantasma de criar e o checkbox dos marcados como na aba Squads (desde 21/10: o squad
 * criado daqui já nasce do cliente, porque `useCreateSquad` lê o cliente escolhido), e
 * o squad aceso abre a ficha para o cliente, com a tabela do processo. A sub-aba com o
 * nome do cliente saiu da aba Squads do acervo: mudou para cá.
 */
export function ClientSquadsView({
  tenantId,
  nomeDoCliente,
  squadSlug,
  header,
  gestos,
  busca = "",
  onCriar,
}: {
  tenantId: string;
  nomeDoCliente: string;
  /** O squad da URL do Studio: a seção abre já nele, se ele é do cliente. */
  squadSlug: string | null;
  header: ReactNode;
  /** Arquivar e excluir, emprestados pelo `ComposeView`; sem eles a coluna não tem ⋮,
      e sem os de vários a grade não tem checkbox. */
  gestos?: GestosDoSquad;
  /** A lupa do cabeçalho: recorta a grade por nome ou descrição. */
  busca?: string;
  /** Abre o diálogo de criar squad (quem o monta é a aba, que também tem o botão do
      cabeçalho). Ausente, a grade não tem o card fantasma: criar é só do mjv-admin. */
  onCriar?: () => void;
}) {
  const { state } = useStudioStore();
  /* A cópia do cliente ocupa o lugar do original (spec 2026-10-22 cópia do cliente): o
     squad do acervo que ele personalizou sai, e a cópia entra na posição dele. */
  const squads = useSquadsDaAbaDoCliente(tenantId);
  /* Os agentes já vêm na visão do cliente, com a cópia dele no lugar do acervo: a aba
     monta a loja por `StudioVistaProvider` (23/10). */
  const agentes = state.agents;
  const termo = busca.trim().toLocaleLowerCase();
  const visiveis = termo
    ? squads.filter(
        (s) =>
          s.name.toLocaleLowerCase().includes(termo) ||
          (s.description ?? "").toLocaleLowerCase().includes(termo),
      )
    : squads;
  const navigate = useNavigate();
  /* A URL é a fonte do squad aberto (21/10): abrir um card ou um nome navega para o
     Studio com o slug, e a trilha volta à URL sem squad. Derivado da URL, e não copiado
     num estado, porque a audiência pode chegar depois do primeiro render; o slug de um
     squad que não é do cliente não acende nada. */
  const aceso = squadSlug && squads.some((s) => s.slug === squadSlug) ? squadSlug : null;
  const setAceso = (slug: string | null) => navigate(studioPath(slug, "client"));
  /* Trocar de cliente desmarca. Só na TROCA, para o primeiro render não zerar nada. */
  const clienteAnterior = useRef(tenantId);
  useEffect(() => {
    if (clienteAnterior.current === tenantId) return;
    clienteAnterior.current = tenantId;
    setMarcados(new Set());
  }, [tenantId]);
  const squadAceso = squads.find((s) => s.slug === aceso) ?? null;
  const podeAssociar = useCanManageSquad();
  /* A vista do squad aberto, na coluna do segundo nível (23/10): Squad, a ficha como a
     do acervo, ou Processos, a grade agentes × fases. Trocar de squad volta à ficha,
     como na coluna do squad aberto do Squad Studio. */
  const [vista, setVista] = useState<VistaDoSquad>("squad");
  useEffect(() => setVista("squad"), [aceso]);

  /* O pool de experts dos cards: os da API, completados pelos que só a loja tem. */
  const corpusAgents = useCorpusAgents();
  const experts = useMemo(
    () => expertsParaFicha(corpusAgents.agents, agentes, state.methods),
    [corpusAgents.agents, agentes, state.methods],
  );

  /* Os marcados da grade, como na aba Squads: o checkbox só existe com os gestos de
     vários, e a lista inteira se deriva da loja, para um squad arquivado ou excluído
     por outro caminho não ficar contado. */
  const [marcados, setMarcados] = useState<ReadonlySet<string>>(new Set());
  const podeMarcar = Boolean(gestos?.arquivarVarios && gestos?.excluirVarios);
  const marcadosDoCliente = squads.filter((s) => marcados.has(s.slug));
  const alternarMarcado = (slug: string, marcado: boolean) =>
    setMarcados((atuais) => {
      const proximo = new Set(atuais);
      if (marcado) proximo.add(slug);
      else proximo.delete(slug);
      return proximo;
    });
  const tirarDosMarcados = (slugs: readonly string[]) =>
    setMarcados((atuais) => new Set([...atuais].filter((s) => !slugs.includes(s))));
  const arquivarMarcados = async () => {
    if (!gestos?.arquivarVarios) return;
    tirarDosMarcados(await gestos.arquivarVarios(marcadosDoCliente));
  };
  const excluirMarcados = async () => {
    if (!gestos?.excluirVarios) return;
    tirarDosMarcados(await gestos.excluirVarios(marcadosDoCliente));
  };

  /* Desassociar confirma antes (o squad some desta lista na hora, embora fique no
     acervo) e grava como a lixeira do grupo Clientes da ficha (`ColunaDoSquad`). Só o
     squad do corpus: a cópia em rascunho guarda a audiência na loja, e o `PUT` não
     conhece o slug dela. */
  const { audienceOf, setAudience } = useSquadAudience();
  const [desassociando, setDesassociando] = useState<StudioSquad | null>(null);
  const [gravando, setGravando] = useState(false);
  const desassociar = async (squad: StudioSquad) => {
    const ids = audienceOf(squad.slug)?.tenantIds ?? [];
    setGravando(true);
    try {
      /* A falha já virou toast no hook; o diálogo fica para tentar de novo. */
      const ok = await setAudience(squad.slug, { allClients: false, tenantIds: ids.filter((t) => t !== tenantId) });
      if (!ok) return;
      toast.success("Squad desassociado", { description: `${squad.name} segue no acervo.` });
      setDesassociando(null);
      if (aceso === squad.slug) setAceso(null);
      tirarDosMarcados([squad.slug]);
    } finally {
      setGravando(false);
    }
  };
  const acoes =
    gestos &&
    ((squad: StudioSquad) =>
      acoesDoSquad(
        squad,
        gestos,
        squad.audience ? undefined : ITEM_DO_MENU.desassociar(() => setDesassociando(squad)),
      ));

  /* A trilha começa na contagem, como a da aba Squads (21/10): o nome do cliente já está
     na aba do header ("Squads do <cliente>"), e repeti-lo como primeiro passo só empurrava
     o que a seção tem. */
  const passos: Passo[] = [{ rotulo: plural(squads.length, "squad", "squads"), onClick: () => setAceso(null) }];
  if (squadAceso && vista !== "squad") {
    passos.push(
      { rotulo: squadAceso.name, onClick: () => setVista("squad") },
      { rotulo: rotuloDaVista(vista) },
    );
  } else if (squadAceso) {
    passos.push({ rotulo: squadAceso.name });
  }

  return (
    <Moldura
      header={header}
      arvoreLabel={`Squads de ${nomeDoCliente}`}
      arvore={
        <ArvoreDeSquads
          squads={squads}
          selecionado={aceso}
          onAbrir={(s) => setAceso(s.slug)}
          acoes={acoes}
        />
      }
      trilha={<Trilha passos={passos} />}
      /* O segundo nível do squad aberto, na posição do "Clientes associados" do Squad
         Studio (23/10): associar a clientes é só de lá, e aqui a coluna só escolhe a vista,
         a mesma navegação que a coluna do Squad Studio tem acima dos clientes. */
      aberto={
        squadAceso ? (
          <ColunaDoAberto label={squadAceso.name}>
            <NavegacaoDoSquad vista={vista} onVista={setVista} />
          </ColunaDoAberto>
        ) : undefined
      }
      /* As ações dos marcados, na linha da trilha, as mesmas da aba Squads: aparecem ao
         marcar e somem com a ficha aberta, que tem as suas. */
      acoesDaTrilha={
        !squadAceso && podeMarcar && marcadosDoCliente.length > 0 ? (
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="xs" disabled={gestos?.ocupado} onClick={() => void arquivarMarcados()}>
              <Archive />
              Arquivar
            </Button>
            <Button variant="secondary" size="xs" disabled={gestos?.ocupado} onClick={() => void excluirMarcados()}>
              <Trash2 />
              Excluir
            </Button>
          </div>
        ) : undefined
      }
    >
      <ScrollArea className="min-h-0 flex-1">
        <div className={cn("p-6", SOB_A_TRILHA)}>
          {squadAceso ? (
            <FichaDoSquadParaOCliente
              tenantId={tenantId}
              nomeDoCliente={nomeDoCliente}
              squad={squadAceso}
              gestos={gestos}
              vista={vista}
              experts={experts}
            />
          ) : squads.length === 0 && !onCriar ? (
            /* A instrução segue quem pode cumpri-la: o member não chega à ficha do squad. */
            <div className="flex flex-col items-center gap-3 py-8 text-center text-small text-muted-foreground">
              <p>
                {podeAssociar
                  ? `Nenhum squad associado a ${nomeDoCliente}. Associe pela ficha do squad, na aba Squads.`
                  : `Nenhum squad associado a ${nomeDoCliente}. Peça a um mjv-admin para associar.`}
              </p>
              {podeAssociar && (
                <Button variant="outline" size="sm" onClick={() => navigate(studioPath(null, "squads"))}>
                  Abrir Squads
                </Button>
              )}
            </div>
          ) : visiveis.length === 0 && termo ? (
            <p className="py-8 text-center text-small text-muted-foreground">
              Nenhum squad com esse nome · limpe a busca.
            </p>
          ) : (
            <>
              <CatalogGrid className="auto-rows-fr">
                {/* Primeiro da grade, como na aba Squads: criar é a ação da tela, e o
                    squad nasce já associado ao cliente escolhido. */}
                {onCriar && (
                  <CatalogCreateCard onClick={onCriar} className="h-full min-h-[150px]">
                    Criar squad
                  </CatalogCreateCard>
                )}
                {visiveis.map((squad) => (
                  <SquadCard
                    key={squad.slug}
                    squad={studioSquadToExpertSquad(
                      squad,
                      state.recipes.find((r) => r.slug === squad.recipeSlug) ?? null,
                      agentes,
                    )}
                    experts={experts}
                    lifecycle={squad.lifecycle}
                    selecao={
                      podeMarcar
                        ? { marcado: marcados.has(squad.slug), onChange: (v) => alternarMarcado(squad.slug, v) }
                        : undefined
                    }
                    onClick={() => setAceso(squad.slug)}
                  />
                ))}
              </CatalogGrid>
              {squads.length === 0 && (
                <p className="pt-4 text-center text-small text-muted-foreground">
                  Nenhum squad associado a {nomeDoCliente}. Crie um aqui, ou associe pela ficha do squad na aba
                  Squads.
                </p>
              )}
            </>
          )}
        </div>
      </ScrollArea>
      <Dialog open={desassociando !== null} onOpenChange={(open) => !open && !gravando && setDesassociando(null)}>
        <DialogContent className="sm:max-w-xs">
          <DialogHeader>
            <DialogTitle>Desassociar este squad?</DialogTitle>
            <DialogDescription>
              {desassociando?.name} sai da lista de {nomeDoCliente} e das sessões dele, e segue no acervo. O
              contexto de {nomeDoCliente} fica guardado.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={gravando} onClick={() => setDesassociando(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={gravando}
              onClick={() => desassociando && void desassociar(desassociando)}
            >
              {gravando ? "Desassociando…" : "Desassociar squad"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Moldura>
  );
}
