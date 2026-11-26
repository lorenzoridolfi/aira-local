import { useCallback, useEffect, useMemo, useState, type RefObject } from "react";
import { useNavigate } from "react-router";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { SOB_A_TRILHA } from "../../components/Moldura";
import { SquadCard } from "../../components/SquadCard";
import { SquadExplorerModal } from "../../components/SquadExplorerModal";
import { CatalogCreateCard, CatalogGrid } from "@aira/ui/components/catalog-card";
import { squadLifecycleOfTab } from "../../library/library-nav";
import type { ExpertSquad, SquadsTab } from "../../types";
import { CreateSquadDialog } from "../create/CreateSquadDialog";
import { soArquivados, useStudioStore } from "../lib/studio-store";
import type { StudioSquad } from "../lib/studio-types";
import { studioPath } from "../studio-routes";
import { useDuplicateSquad } from "../lib/use-duplicate-squad";
import {
  DEFAULT_SHELF_FILTERS,
  filterStudioSquads,
  useStudioSquads,
} from "../lib/use-studio-squads";
import { useStudioSquadsV3 } from "../lib/use-studio-squads-v3";
import { isVisibleTo } from "@/lib/audience";
import { audienceForDisplay } from "../../lib/filter-squads";
import { useSquadAudienceContext } from "../../lib/use-squad-audience";
import { useSquadSessionsSummaries } from "../lib/use-squad-sessions-summary";
import {
  studioAgentsToExperts,
  studioSquadToExpertSquad,
} from "../lib/studio-to-vitrine";
import { agentesDoAcervo } from "../lib/copia-do-cliente";


/**
 * A prateleira de squads na visão de quem AUTORA — o mesmo
 * `/canvas/library/squads` que o cliente abre, com o feed trocado e as ações
 * ligadas.
 *
 * É o `SquadCard` da vitrine, não um card próprio: o objeto é o mesmo e o que
 * muda com a capability é o que se pode FAZER com ele. O corpus chega aqui
 * adaptado por `studio-to-vitrine` (função pura), então o card não conhece
 * `StudioSquad` — quem se adapta é o dado.
 *
 * Sem painel de árvore à esquerda: ele duplicava a grade e comia a largura de
 * um card. O detalhe que ele mostrava não se perdeu — é a ficha que o clique
 * no card abre, a MESMA que o cliente vê. As ações do autor (abrir no Squad
 * Studio, duplicar) são botões dela desde 11/09: o hover do card com três
 * ações não dizia qual squad se trabalhava, e o card passou a ser igual para
 * todo perfil.
 */
interface AuthoredSquadShelfProps {
  /** "Criar squad" mora no header da biblioteca; o dialog é daqui. A tela de
      fora publica o gatilho neste ref (mesmo arranjo do upload de Conhecimento),
      em vez de importar o dialog e puxar o chunk do corpus junto. */
  createTriggerRef?: RefObject<(() => void) | null>;
  /** Criar squad liberado? Governa as TRÊS portas daqui: o card fantasma da
      grade, o gatilho do header (`createTriggerRef`) e o Duplicar da ficha, que
      também gera um squad. Obrigatória, como o `canUpload` do KnowledgeExplorer:
      default liberando seria fail-open. Quem passa decide por `canCreateSquad`
      (só o mjv-admin, na biblioteca e no Squad Studio). */
  canCreate: boolean;
  /** Aba do cabeçalho (Todas · Ativas · Rascunhos). Controlada de fora pelo
      mesmo motivo que `agentTab`: quem desenha a barra é o header, e ele mora
      na tela, não na prateleira. */
  tab: SquadsTab;
  /** Busca do cabeçalho. Subiu para lá em 2026-09-09, junto com a de Agentes e
      a de Sessões: a lupa é a mesma nas cinco seções, na mesma ponta da mesma
      linha. Aqui ela era um `Input` dentro da grade, no `ShelfFilters`. */
  query: string;
  /** O que o clique no card faz. Ausente = abre a ficha (a biblioteca);
      presente = o Squad Studio sem squad (11/09), onde clicar num card é
      escolhê-lo para trabalhar, e as ações do hover não existem. */
  onOpen?: (squad: StudioSquad) => void;
  /** De onde vem a LISTA. `store` (default) = a loja do Estúdio, semeada da
      fixture — a biblioteca. `v3` = `GET /squad/v1/squads`, o acervo do banco,
      completado pela loja — o Squad Studio (spec `studio-estante-via-v3`, 25/09). */
  fonte?: "store" | "v3";
  /** O cliente da aba dele no Squad Studio (15/10): a grade fica só com os squads
      que ele usa (associados a ele ou a todos os clientes). Ausente/`null` = sem
      recorte por audiência. */
  cliente?: string | null;
  /** A aba Arquivados do Squad Studio (07/10): os mesmos cards, só dos arquivados, sem
      o card de criar. Arquivar marca o squad na loja e não o tira dela, então o card é o
      de sempre, e o squad só muda de aba. */
  arquivados?: boolean;
  /** Os cards ganham o checkbox do `SquadCard` (07/10 e 15/10): quem guarda os marcados
      é a tela, que tem os botões de agir sobre eles. */
  selecao?: {
    marcados: ReadonlySet<string>;
    onToggle: (squad: StudioSquad, marcado: boolean) => void;
  };
}

export function AuthoredSquadShelf({
  createTriggerRef,
  canCreate,
  tab,
  query,
  onOpen,
  fonte = "store",
  cliente = null,
  arquivados = false,
  selecao,
}: AuthoredSquadShelfProps) {
  const navigate = useNavigate();
  const { state } = useStudioStore();
  /* Os dois eixos que sobraram moram os DOIS no cabeçalho: a aba manda na
     situação, a lupa na busca. A prateleira não guarda filtro nenhum desde que
     "Processo" saiu (09/09) — ela só compõe o que o cabeçalho já decidiu. */
  const filtrosDaAba = useMemo(
    () => ({ ...DEFAULT_SHELF_FILTERS, query, lifecycle: squadLifecycleOfTab(tab) }),
    [query, tab],
  );
  const [fichaDe, setFichaDe] = useState<ExpertSquad | null>(null);
  const [criando, setCriando] = useState(false);
  /* As duas fontes são chamadas sempre (hooks não são condicionais); a da v3 só
     dispara a leitura quando é a fonte. */
  const daLoja = useStudioSquads(filtrosDaAba);
  const daV3 = useStudioSquadsV3(filtrosDaAba, fonte === "v3");
  /* Os arquivados vêm da loja (os do banco chegam por `useArquivoDeSquads`), com a busca
     do cabeçalho; a aba não recorta por situação. */
  const doArquivo = useMemo(
    () =>
      filterStudioSquads(soArquivados(state.squads, state.arquivados), {
        ...DEFAULT_SHELF_FILTERS,
        query,
      }),
    [state.squads, state.arquivados, query],
  );
  const daAba = arquivados ? doArquivo : fonte === "v3" ? daV3.squads : daLoja;
  const carregando = !arquivados && fonte === "v3" && daV3.loading;
  const erro = !arquivados && fonte === "v3" ? daV3.error : null;
  const podeCriarAqui = canCreate && !arquivados;
  /* A audiência tem duas fontes: a cópia em rascunho a guarda na loja (o `PUT`
     da API não conhece o slug dela), o squad do corpus está no mapa da API. */
  const ctx = useSquadAudienceContext();
  const audienceDe = useCallback(
    (slug: string) =>
      state.squads.find((s) => s.slug === slug)?.audience ?? ctx.audienceOf(slug),
    [state.squads, ctx],
  );
  /* Fora da aba do cliente, a lista é a que a fonte devolve — na v3, a resposta de
     `GET /squad/v1/squads`. Na aba do cliente (15/10, usuário) recorta pela audiência,
     agora que o mapa existe (`GET /squad/catalog/audience`, v4). */
  const squads = useMemo(
    () => (cliente ? daAba.filter((s) => isVisibleTo(audienceDe(s.slug), cliente)) : daAba),
    [daAba, cliente, audienceDe],
  );
  /* Uma requisição para a estante inteira (pin 2); `null` = sem rede, o card
     degrada para "—". Slug ausente no agrupamento = squad nunca rodou → 0. */
  const resumos = useSquadSessionsSummaries();
  const duplicar = useDuplicateSquad();

  /* Pool de experts do CORPUS (não o seed da vitrine): é o que resolve membro e
     avatar dos cards. Memoizado porque o card resolve membro por `.find` a cada
     render e a lista inteira é reconstruída a cada agente. A cópia de um agente
     feita para um cliente não entra no acervo (`agentesDoAcervo`). */
  const experts = useMemo(() => studioAgentsToExperts(agentesDoAcervo(state.agents)), [state.agents]);

  /* Publica/limpa o gatilho do header. A limpeza importa: sem ela o header
     manteria uma função de uma prateleira desmontada e "Criar squad" abriria um
     dialog órfão ao voltar para a seção. Desde 09/09 o gatilho abre o
     `CreateSquadDialog` daqui, em vez de navegar para uma tela. */
  useEffect(() => {
    if (!createTriggerRef || !canCreate) return;
    createTriggerRef.current = () => setCriando(true);
    return () => {
      createTriggerRef.current = null;
    };
  }, [createTriggerRef, canCreate]);

  return (
    <ScrollArea className="min-h-0 flex-1">
      <div className={`p-6 ${SOB_A_TRILHA}`}>
        {carregando ? (
          <p className="py-8 text-center text-small text-muted-foreground">Carregando squads…</p>
        ) : erro ? (
          /* Sem cair na fixture (EV3-06): o acervo mostrado é o do banco ou nenhum. */
          <p role="alert" className="py-8 text-center text-small text-destructive">
            Não foi possível carregar os squads · {erro}
          </p>
        ) : arquivados && squads.length === 0 && !query.trim() ? (
          <p className="py-8 text-center text-small text-muted-foreground">
            Nenhum squad arquivado.
          </p>
        ) : squads.length === 0 ? (
          <p className="py-8 text-center text-small text-muted-foreground">
            Nenhum squad com esses filtros · limpe a busca ou troque de aba.
          </p>
        ) : (
          <CatalogGrid className="auto-rows-fr">
            {/* Primeiro da grade desde 09/09: criar é a ação da tela. A altura
                é a do SquadCard, maior que a do card de catálogo. */}
            {podeCriarAqui && (
              <CatalogCreateCard onClick={() => setCriando(true)} className="h-full min-h-[150px]">
                Criar squad
              </CatalogCreateCard>
            )}

            {squads.map((squad) => {
              /* Com a receita: é ela que carrega as fases, e o entregável sai do
                 par (manifesto, processo). O autor já tem os dois na loja, então a
                 ficha dele mostra o resumo sem pedir nada ao motor. */
              const vitrine = studioSquadToExpertSquad(
                squad,
                state.recipes.find((r) => r.slug === squad.recipeSlug) ?? null,
              );
              const abrirFicha = () => setFichaDe(vitrine);
              return (
                <SquadCard
                  key={squad.slug}
                  squad={vitrine}
                  experts={experts}
                  /* Arquivado não é "Ativa" nem "Rascunho": o canto é o checkbox. */
                  lifecycle={arquivados ? undefined : squad.lifecycle}
                  selecao={
                    selecao
                      ? {
                          marcado: selecao.marcados.has(squad.slug),
                          onChange: (v) => selecao.onToggle(squad, v),
                        }
                      : undefined
                  }
                  sessions={resumos === null ? null : { count: resumos[squad.slug]?.count ?? 0 }}
                  audience={ctx.isMjv ? audienceForDisplay(squad.slug, audienceDe) : undefined}
                  /* Na biblioteca o card inteiro abre a ficha — a ação segura:
                     clicar num card não pode levar alguém direto para uma tela
                     que grava; abrir no estúdio e duplicar são botões DA FICHA
                     (11/09; eram o hover do card). No estúdio o clique É
                     escolher o squad. */
                  onClick={onOpen ? () => onOpen(squad) : abrirFicha}
                />
              );
            })}
          </CatalogGrid>
        )}
      </div>

      <CreateSquadDialog aberto={criando} onClose={() => setCriando(false)} cliente={cliente} />

      {fichaDe && (
        <SquadExplorerModal
          open
          onOpenChange={(aberto) => !aberto && setFichaDe(null)}
          squad={fichaDe}
          experts={experts}
          audience={ctx.isMjv ? audienceForDisplay(fichaDe.id, audienceDe) : undefined}
          /* Só o squad do corpus edita a audiência pelo `PUT`; a cópia em
             rascunho tem a dela na loja. */
          audienceSlug={
            state.squads.find((s) => s.slug === fichaDe.id)?.audience ? undefined : fichaDe.id
          }
          /* O `id` da vitrine é o slug da loja (`studioSquadToExpertSquad`).
             As duas ações trocam de tela ou de squad, então fecham a ficha. */
          onOpenInStudio={() => {
            setFichaDe(null);
            navigate(studioPath(fichaDe.id));
          }}
          onDuplicate={
            canCreate
              ? () => {
                  const original = state.squads.find((s) => s.slug === fichaDe.id);
                  if (!original) return;
                  setFichaDe(null);
                  duplicar(original);
                }
              : undefined
          }
        />
      )}
    </ScrollArea>
  );
}
