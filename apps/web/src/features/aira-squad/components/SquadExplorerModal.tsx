/**
 * SquadExplorerModal — a ficha de um time, em dois níveis.
 *
 * Substitui o `SquadInfoDialog`, que era título + missão + uma lista vertical de agentes:
 * quem abria a ficha via QUEM estava na mesa e não via O QUE o time entrega nem por
 * quantas fases ele passa. Aqui o primeiro nível responde as três (entregável, processo,
 * mesa) e a lateral navega para um agente por vez, mostrando o mesmo perfil que a aba
 * Agentes já usa (`AgentCard variant="detail"`, com os métodos escopados no time).
 *
 * O esqueleto — diálogo responsivo, lateral colapsável, painel com rolagem própria — é o
 * do `PersonaExplorerModal` das personas sintéticas, COPIADO e não importado: aquele lê
 * `PersonaProfile` em cada filho (mini-card e perfil), e generalizá-lo por render-slot
 * mudaria a superfície de um componente estável para servir a um segundo caso. O que se
 * repete são ~40 linhas de layout; o que não se repete é o conteúdo, que é o assunto.
 *
 * `deliverable` e `phases` são OPCIONAIS no `ExpertSquad`: o feed do cliente (JSON da
 * vitrine) e o catálogo do seed não os carregam. Ausente, a seção não é desenhada — a
 * ficha diz menos, não diz errado.
 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Archive, ArrowRight, Blocks, ChevronLeft, Eye, LayoutTemplate, ChevronRight, Copy, Pencil, Play, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { CatalogCard, CatalogGrid } from "@aira/ui/components/catalog-card";
import { Button } from "@aira/ui/components/button";
import { Chip } from "@aira/ui/components/chip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Heading } from "@aira/ui/components/heading";
import { Input } from "@aira/ui/components/input";
import { Textarea } from "@aira/ui/components/textarea";
import { IconButton } from "@aira/ui/components/icon-button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { useIsMobile } from "@aira/ui/components/use-mobile";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogTitle,
} from "@/components/shared/responsive-modal";
import { Astroid } from "@/components/icons/astroid";
import { PencilSparkles } from "@/components/icons/pencil-sparkles";
import { agentAvatarIcon } from "@/components/shared/tree-icons";
import { cn } from "@/lib/utils";
import type { Audience, AudienceLike } from "@/lib/audience";
import { useTenants } from "@/features/tenants/hooks/use-tenants";
import { useIsMjvAdmin } from "@/providers/AuthProvider";
import { AgentCard } from "./AgentCard";
import { AudienceBadge } from "./AudienceBadge";
import { useSquadAudience } from "../lib/use-squad-audience";
import { LinhaDeAgente } from "./AgentsExplorerPanel";
import { DETAIL_FRAME, DETAIL_MAX_WIDTH } from "../lib/catalog-card";
import { SOB_A_TRILHA } from "./Moldura";
import { expertAvatarSrc } from "../lib/expert-avatar";
import { squadExpertIds } from "../lib/squad";
import { formaIcon, formaLabel } from "../studio/compose/primitives";
import { templateDaForma } from "../studio/lib/templates";
import { loadModulosCorpus } from "../studio/lib/modulos";
import type { Expert, ExpertSquad } from "../types";

/** O item aberto no painel: o resumo do time, ou um agente da mesa. */
const RESUMO = "__resumo__";
/* O painel da camada do squad para um cliente (spec 2026-09-22 §5.3): `cliente:<id>`,
   ao lado de RESUMO e do id do agente, porque é o mesmo painel que eles usam. */

/** A altura do header da LATERAL: a linha da contagem e do chevron. Era a dos dois,
    o da lateral e o do painel, porque o que se via quando divergiam era a borda
    inferior quebrando no meio do modal. Desde 21/09 o painel não tem header — o nome
    do squad entrou na moldura da ficha, como o do agente na dele.

    Sob a trilha da `Moldura` (a ficha no Squads do estúdio) a linha sobe para a
    distância que todo primeiro bloco guarda da trilha (`SOB_A_TRILHA`, 18/09): com
    os 60px centrados ela ficava a 34px dela. A caixa encolhe aos 28px do chevron e
    os 14px de baixo ficam. */
const ALTURA_DO_HEADER =
  "h-[60px] group-data-[trilha]/moldura:box-content group-data-[trilha]/moldura:h-7 group-data-[trilha]/moldura:pb-3.5";

interface SquadExplorerBodyProps {
  squad: ExpertSquad;
  /** Catálogo de experts — resolve os membros do time. */
  experts: Expert[];
  /** Aciona o squad direto pelo modal. Omitido = botão não aparece. */
  onUseSquad?: () => void;
  /** Sugere um squad alternativo. Omitido = botão não aparece. */
  onSwitchSquad?: () => void;
  /** As ações de quem AUTORA (2026-09-11): abrir o squad no Squad Studio e
      duplicar. Moravam no hover do card da prateleira (Visualizar · Duplicar
      · Editar), e saíram de lá: o card passou a ser o mesmo para todo
      perfil, e o clique nele abre esta ficha. Gated por `useCanManageSquad`
      no chamador; omitidas, o rodapé não as desenha. */
  onOpenInStudio?: () => void;
  onDuplicate?: () => void;
  /** Tira o squad da lista e o leva para a aba Arquivados (Squad Studio, só o
      mjv-admin). Omitido = o botão não aparece. */
  onArchive?: () => void;
  /** Exclui o squad de vez, com confirmação de quem chama (Squad Studio, 15/10).
      Omitido = o botão não aparece. */
  onDelete?: () => void;
  /** Ações que trocam as de autoria, na mesma linha do nome: a ficha do squad
      arquivado leva Restaurar e Excluir (Squad Studio, 07/10). */
  actions?: ReactNode;
  /** Quem vê e roda este squad, para a seção "Clientes que usam". Vem de fora
      porque a ficha serve três telas e nenhuma delas tem a mesma fonte: no
      compor é o rascunho da loja, na biblioteca é o mapa da API
      (`lib/use-squad-audience.ts`). Ausente = a seção não aparece. */
  audience?: AudienceLike;
  /** O slug do CORPUS quando a audiência se edita aqui (o `PUT` da API, só o
      mjv-admin): a seção ganha "Associar a clientes". Ausente = cópia em
      rascunho, cuja audiência vive na loja e o `PUT` não conhece (404), ou
      quem não edita. A associação é do squad original, sempre: dar acesso a
      um cliente não é duplicar (usuário, 22/09). */
  audienceSlug?: string | null;
  /** "Editar conteúdo": os DADOS do squad, nome e descrição, que é o que o card
      mostra (a intenção de 11/09 registrada no `ComposeView`). O processo é a
      outra porta, `onOpenInStudio`. Omitido = a ficha é só leitura. */
  onSaveContent?: (dados: { name: string; description: string }) => void;
  /** O rótulo do botão de `onOpenInStudio`: dentro do estúdio ele é "Abrir no
      Workflows", porque já se está no Squad Studio. */
  openInStudioLabel?: string;
  /** A ficha é só o resumo: sem a lateral (Resumo + agentes da mesa) e sem abrir a
      camada do par pelo painel. É a do Squad Studio: lá a coluna da `Moldura` já
      lista os squads, e uma segunda navegação ao lado era demais. O card da mesa
      abre o agente no diálogo da biblioteca, cuja lateral é a volta. */
  somenteResumo?: boolean;
  /** O agente em que a ficha abre; ausente = o resumo. É o card da mesa da ficha
      `somenteResumo` abrindo o diálogo já no agente clicado. */
  agenteInicial?: string;
  /** O entregável desenhado, o bloco 4 do Workflows (`DeliverableSummary`). Presente =
      o card do template ganha hover e o olho, e o clique abre um diálogo com ele.
      Só o Studio o tem: é quem conhece o squad e a receita inteiros. */
  entregavelDesenhado?: ReactNode;
  /** No lugar do resumo, sob a linha do nome: a vista Processos ou Entregável que a
      coluna do squad aberto escolhe no Squad Studio (`VistasDoSquad`, 23/10). */
  corpo?: ReactNode;
  /** A tag de um cliente em "Clientes que usam" leva ao contexto dele, na aba do
      cliente do Studio (spec 2026-10-19 §5.6). Quem monta decide para onde ir; sem
      isto a tag é só texto. */
  onAbrirContexto?: (tenantId: string) => void;
  /** "Fechar" no rodapé. Ausente = a ficha não está num diálogo. */
  onClose?: () => void;
  /** Embrulha o título — o diálogo o faz `ResponsiveDialogTitle`. */
  renderTitle?: (titulo: ReactNode) => ReactNode;
}

interface SquadExplorerModalProps extends Omit<SquadExplorerBodyProps, "onClose" | "renderTitle"> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SquadExplorerModal({
  open,
  onOpenChange,
  ...ficha
}: SquadExplorerModalProps) {
  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange} mobileDirection="right">
      <ResponsiveDialogContent
        className="flex h-[76vh] max-h-[660px] max-w-[1000px] gap-0 overflow-hidden p-0 sm:max-w-[1000px]"
        mobileClassName="!w-full !max-w-none sm:!max-w-none !flex-row gap-0 p-0 overflow-hidden"
        /* O Radix auto-foca o primeiro focável, que aqui é o botão de recolher — e o
           tooltip do DS abre no foco. Mesmo motivo do PersonaExplorerModal. */
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <SquadExplorerBody
          {...ficha}
          onClose={() => onOpenChange(false)}
          /* O nome é também o título acessível do diálogo. */
          renderTitle={(titulo) => <ResponsiveDialogTitle asChild>{titulo}</ResponsiveDialogTitle>}
        />
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}

/**
 * O corpo da ficha: a lateral (resumo + agentes da mesa), o painel e o rodapé de
 * ações. Extraído do diálogo em 2026-09-11 para a aba Squads do Squad Studio
 * mostrar a MESMA ficha na área da direita, sem modal (usuário: "coloque na área
 * do preview o conteúdo que aparece no dialog"). O diálogo é só a moldura.
 */
export function SquadExplorerBody({
  onClose,
  onAbrirContexto,
  renderTitle = (titulo) => titulo,
  openInStudioLabel = "Abrir no Squad Studio",
  squad,
  experts,
  onUseSquad,
  onSwitchSquad,
  onOpenInStudio,
  onDuplicate,
  onArchive,
  onDelete,
  actions,
  onSaveContent,
  audience,
  audienceSlug,
  somenteResumo = false,
  agenteInicial,
  entregavelDesenhado,
  corpo,
}: SquadExplorerBodyProps) {
  /* `null` = lendo. O rascunho não nasce do `squad` a cada render: começar a
     editar é que o copia, senão cada tecla seria desfeita pela prop. */
  const [rascunho, setRascunho] = useState<{ name: string; mission: string } | null>(null);
  const editando = rascunho !== null;
  const [selecionado, setSelecionado] = useState<string>(agenteInicial ?? RESUMO);
  /* Na ficha só de resumo, o agente que o card da mesa abriu no diálogo. */
  const [agenteNoDialogo, setAgenteNoDialogo] = useState<string | null>(null);
  /* Nasce ABERTA (usuário, 14/09), como a lista da aba Agentes aberta: a lateral é a
     navegação da ficha, e recolhida ela escondia os nomes atrás de rostos. Até então
     nascia recolhida porque o resumo já lista a mesa em cards. No celular ela é
     sempre o rail: o diálogo ocupa a tela, e 240px de nomes deixariam o painel sem
     largura. */
  const [recolhida, setRecolhida] = useState(false);
  const isMobile = useIsMobile();
  const noRail = recolhida || isMobile;

  /* A mesa na ordem de exibição, com o lead à frente (`mesaDoSquad`). */
  const mesa = useMemo(() => mesaDoSquad(squad, experts), [squad, experts]);

  /* Reabrir a ficha de OUTRO time com o painel parado no agente anterior mostraria um
     perfil que não é daquela mesa. Volta ao resumo sempre que o time muda. */
  /* A associação a clientes em rascunho: marcar no menu ou tirar
     um chip muda a tela, e o cabeçalho vira "Cancelar · Salvar". Até ali cada
     clique gravava na hora, sem volta. `null` = nada pendente. */
  const [audienciaPendente, setAudienciaPendente] = useState<Audience | null>(null);
  const audienciaNaTela: AudienceLike | undefined = audienciaPendente ?? audience;

  useEffect(() => {
    setSelecionado(agenteInicial ?? RESUMO);
    setAgenteNoDialogo(null);
    /* Trocar de squad com a edição aberta salvaria o texto de um no outro. */
    setRascunho(null);
    setAudienciaPendente(null);
  }, [squad.id]);

  const aberto = mesa.find((m) => m.expert.id === selecionado);
  /* A camada do par é do squad original, como a audiência: sem `audienceSlug` (cópia
     em rascunho, ou quem não edita) as tags seguem só texto. */
  const { setAudience } = useSquadAudience();
  /* Quem grava a audiência é quem tem o "Associar a clientes": o mjv-admin, no
     squad do corpus (a mesma regra do `AudienceBadge`). */
  const podeDesassociar = useIsMjvAdmin() && audienceSlug != null;

  return (
    <>
    {!somenteResumo && (
    <aside
      aria-label="Resumo e agentes do squad"
      /* 64px de rail e 240px aberta, as medidas da lista da aba Agentes
         (`AgentsListPanel`), cujas linhas esta lateral usa. Sem traço à
         direita desde 18/09, como a `ColunaDoAberto` (usuário). */
      className={cn(
        "flex shrink-0 flex-col overflow-hidden",
        "transition-[width] duration-300 ease-out",
        noRail ? "w-[64px]" : "w-[240px]",
      )}
    >
      {/* A linha da contagem e do chevron, sem borda embaixo: a que havia
          cortava a ficha em quatro quadrantes. A vertical, entre o trilho e o
          painel, saiu em 18/09: a ficha não tem divisor, e a linha acesa diz
          onde se está. Desde 21/09 ela não espelha mais um header do painel —
          o painel começa direto na moldura da ficha. */}
      <div
        className={cn(
          "hidden items-center sm:flex",
          /* Recolhida, o chevron fica no EIXO dos avatares de baixo. A
             contagem some por opacidade e continua no layout: enquanto ela
             crescia (`flex-1`) empurrava o botão para a direita, 5.5px fora
             do eixo. Largura zero e sem gap, o botão centraliza sozinho. */
          recolhida ? "justify-center gap-0 px-2" : "gap-2 px-3",
          ALTURA_DO_HEADER,
        )}
      >
        {/* A contagem na pele da lista de agentes: legenda apagada, não título. */}
        <span
          className={cn(
            "overflow-hidden whitespace-nowrap text-caption tabular-nums text-muted-foreground",
            "transition-opacity duration-300 ease-out",
            recolhida ? "w-0 flex-none opacity-0" : "flex-1 opacity-100",
          )}
        >
          {mesa.length} {mesa.length === 1 ? "agente" : "agentes"}
        </span>
        <IconButton
          label={recolhida ? "Expandir" : "Recolher"}
          variant="ghost"
          size="xs"
          tooltipSide="right"
          onClick={() => setRecolhida((c) => !c)}
          aria-expanded={!recolhida}
        >
          {recolhida ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
        </IconButton>
      </div>

      {/* Largura INTERNA fixa, como na lista de agentes: recolher só recorta, e
          o rosto fica no mesmo lugar nos dois estados. A conta do rail é a de
          lá: 16px do `px-4` + 8px do `px-2` da linha + o avatar de 16px no
          meio = 64px. */}
      <ScrollArea className="h-0 min-h-0 w-[240px] flex-1 [&>[data-radix-scroll-area-viewport]>div]:!block">
        {/* `pt-2`: a linha tem 32px e o avatar 16px, então 8px aqui põem o
            TOPO do avatar nos mesmos 16px em que o conteúdo do painel começa.
            É a folga que se vê, medida do glifo e não da caixa que o envolve. */}
        <div className="flex flex-col gap-0.5 px-4 pb-4 pt-2">
          {/* Linha mínima (usuário, 14/09): rosto e nome, a mesma da lista da
              aba Agentes. A de antes tinha avatar de 32px e o papel embaixo,
              e o título do lead ("Coordenador do Comitê") segue no card da
              mesa, no resumo. */}
          <LinhaDeAgente
            nome="Resumo"
            avatar={<Astroid className="size-4 shrink-0" />}
            ativo={selecionado === RESUMO}
            recolhida={noRail}
            onClick={() => setSelecionado(RESUMO)}
          />
          {mesa.map(({ expert }) => (
            <LinhaDeAgente
              key={expert.id}
              nome={expert.name}
              avatar={agentAvatarIcon(expertAvatarSrc(expert))}
              ativo={selecionado === expert.id}
              recolhida={noRail}
              onClick={() => setSelecionado(expert.id)}
            />
          ))}
        </div>
      </ScrollArea>
    </aside>
    )}

    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <ScrollArea className="h-0 min-h-0 w-full flex-1 [&>[data-radix-scroll-area-viewport]>div]:!block">
        {/* 16px acima, e não os 24 do `p-6`: a moldura já traz o respiro dela
            por dentro, e o cheio aqui a soltava do topo do painel. Os 24 dos
            lados e de baixo ficam, e são a folga entre a moldura e a borda do
            painel. Sob a trilha da `Moldura` (a ficha no Squads do estúdio) o
            topo zera, como o da ficha do agente: a linha da trilha já deixa o
            respiro (`SOB_A_TRILHA`). */}
        <div className={cn("w-full px-6 pb-6 pt-4", SOB_A_TRILHA)}>
          {/* A largura máxima vale para a MOLDURA, não para o texto: a ficha do
              squad e a do agente medem o mesmo de borda a borda (usuário,
              21/09). Antes o conteúdo media 896px e corria solto sobre o fundo,
              sem o cartão que a ficha do agente tem. No Squad Studio
              (`somenteResumo`) a moldura ocupa a largura do conteúdo, como a
              ficha da aba do cliente (23/10): a coluna ao lado já centra o olho,
              e a grade de Processos precisa da largura. */}
          <div className={cn(!somenteResumo && DETAIL_MAX_WIDTH, DETAIL_FRAME, "flex min-w-0 flex-col gap-6")}>
            {/* O nome mora DENTRO da moldura, como o do agente. Continua sendo
                o título acessível do diálogo e continua dizendo de que time é o
                perfil que a lateral abriu — por isso não é `sr-only`. */}
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                {renderTitle(
                  editando ? (
                    <Input
                      value={rascunho.name}
                      onChange={(e) => setRascunho({ ...rascunho, name: e.target.value })}
                      aria-label="Nome do squad"
                      className="h-9 text-base font-semibold"
                    />
                  ) : (
                    <Heading variant="h4" as="h2">
                      {squad.name}
                    </Heading>
                  ),
                )}
                {/* No Studio a lista dos clientes mora na coluna, mas a ficha
                    continua dizendo quem usa o squad: as tags sob o nome, só
                    leitura. Associar e desassociar é na coluna. */}
                {somenteResumo && audienciaNaTela && (
                  <TagsDeClientes audience={audienciaNaTela} className="mt-3" />
                )}
              </div>
                {/* As ações existem quando há alguma: a de quem roda (Executar) ou
                    a de quem autora (Abrir no Squad Studio, Duplicar). Sem nenhuma,
                    a ficha é só leitura e fecha pelo X.

                    Moram na linha do NOME, à direita, dentro da moldura
                    (desde a tarde de 23/09), como as da ficha do agente. Antes foram um
                    rodapé fixo (até 21/09), o pé do cartão (21/09) e a linha de
                    baixo dele (23/09, de manhã). */}
                {!editando && audienciaPendente && audienceSlug != null ? (
                  /* A associação mudou e ainda não foi gravada: as ações do squad
                     esperam, e o cabeçalho é só desistir ou gravar. */
                  <div className="flex items-center justify-end gap-2">
                    <Button variant="ghost" size="xs" onClick={() => setAudienciaPendente(null)}>
                      Cancelar
                    </Button>
                    <Button
                      size="xs"
                      onClick={() => {
                        void setAudience(audienceSlug, audienciaPendente);
                        setAudienciaPendente(null);
                      }}
                    >
                      Salvar
                    </Button>
                  </div>
                ) : editando ? (
                  /* Em edição o rodapé é só a saída e a gravação: as outras ações
                     agem sobre o squad salvo, e oferecê-las aqui convidaria a
                     duplicar um texto que ainda não existe. Salvar é o primário, e
                     Cancelar ghost, como a ficha do agente desde 16/09. */
                  <div className="flex items-center justify-end gap-2">
                    <Button variant="ghost" size="xs" onClick={() => setRascunho(null)}>
                      Cancelar
                    </Button>
                    <Button
                      size="xs"
                      onClick={() => {
                        onSaveContent?.({ name: rascunho.name, description: rascunho.mission });
                        setRascunho(null);
                      }}
                    >
                      Salvar
                    </Button>
                  </div>
                ) : (
                  (onUseSquad || onOpenInStudio || onDuplicate || onArchive || onDelete || onSaveContent || actions) && (
                  <div className="flex items-center justify-end gap-2">
                    {onClose && (
                      <Button variant="ghost" size="xs" onClick={onClose}>
                        Fechar
                      </Button>
                    )}
                    {/* `actions` só existe nos Arquivados (Restaurar · Excluir), onde
                        os três ícones de autoria estão ausentes: a ordem na tela não
                        muda por ele vir antes. */}
                    {actions}
                    <AcoesDeAutoria onArchive={onArchive} onDelete={onDelete} onDuplicate={onDuplicate} />
                    {onSaveContent && (
                      <IconButton
                        size="xs"
                        label="Editar conteúdo"
                        onClick={() => setRascunho({ name: squad.name, mission: squad.mission ?? "" })}
                      >
                        <Pencil />
                      </IconButton>
                    )}
                    {/* Só quando há para onde alternar: sem o handler o botão ficava
                        montado e inerte, clique sem efeito. Herdado do SquadInfoDialog. */}
                    {onSwitchSquad && (
                      <Button variant="ghost" size="xs" onClick={onSwitchSquad}>
                        <RefreshCw />
                        Alternar time
                      </Button>
                    )}
                    {/* O ícone é o do item da sidebar: é a mesma porta. */}
                    {onOpenInStudio && (
                      <Button size="xs" variant="secondary" onClick={onOpenInStudio}>
                        <PencilSparkles />
                        {openInStudioLabel}
                      </Button>
                    )}
                    {onUseSquad && (
                      <Button size="xs" onClick={onUseSquad}>
                        <Play />
                        Executar
                      </Button>
                    )}
                  </div>
                  )
                )}
            </div>
            {aberto ? (
              <AgentCard
                expert={aberto.expert}
                variant="detail"
                skillIds={aberto.skillIds}
                className="border-0 bg-transparent p-0"
              />
            ) : corpo ? (
              corpo
            ) : (
              <ResumoDoSquad
                squad={squad}
                mesa={mesa}
                onAbrirAgente={somenteResumo ? setAgenteNoDialogo : (id) => setSelecionado(id)}
                audience={audienciaNaTela}
                audienceSlug={audienceSlug}
                onMudarAudiencia={podeDesassociar ? setAudienciaPendente : undefined}
                onAbrirCliente={
                  onAbrirContexto && audienceSlug != null && !somenteResumo ? onAbrirContexto : undefined
                }
                onRemover={podeDesassociar ? setAudienciaPendente : undefined}
                entregavelDesenhado={entregavelDesenhado}
                clientesNaColuna={somenteResumo}
                mission={rascunho?.mission}
                onChangeMission={
                  editando ? (v) => setRascunho({ ...rascunho, mission: v }) : undefined
                }
              />
            )}


          </div>
        </div>
      </ScrollArea>
    </div>
    {/* Sem a lateral, o card da mesa abre o diálogo da biblioteca no agente: a
        lateral dele anda pela mesa e volta ao resumo, e fechar devolve esta ficha
        como estava. */}
    {somenteResumo && (
      <SquadExplorerModal
        open={agenteNoDialogo !== null}
        onOpenChange={(aberto) => !aberto && setAgenteNoDialogo(null)}
        squad={squad}
        experts={experts}
        audience={audienciaNaTela}
        agenteInicial={agenteNoDialogo ?? undefined}
      />
    )}
    </>
  );
}

/* ── Primeiro nível: o resumo ────────────────────────────────────────────── */

/** As tags dos clientes associados, só leitura. Sem associação não desenha nada. */
function TagsDeClientes({ audience, className }: { audience: AudienceLike; className?: string }) {
  const ids = audience.tenantIds ?? [];
  if (!audience.allClients && ids.length === 0) return null;
  return (
    <div className={cn("flex flex-wrap gap-1.5", className)}>
      {audience.allClients ? (
        <Chip variant="muted" size="sm">
          Todos os clientes
        </Chip>
      ) : (
        ids.map((id) => <ChipDoCliente key={id} id={id} />)
      )}
    </div>
  );
}

/** O chip de um cliente em "Clientes que usam". Com `onAbrir` o nome leva ao contexto
    do cliente (a aba dele no Studio, 19/10); com `onRemover`, o X desassocia o cliente.

    Componente, e não `useTenants()` no corpo da ficha: a lista só existe sob o
    `TenantsProvider`, que a ficha do cliente (Triagem, biblioteca) não tem por
    perto; o chip só se desenha quando há audiência, e audiência só chega à ficha
    da MJV. */
function ChipDoCliente({
  id,
  onAbrir,
  onRemover,
}: {
  id: string;
  onAbrir?: () => void;
  onRemover?: () => void;
}) {
  const { tenants } = useTenants();
  const nome = tenants.find((c) => c.id === id)?.name ?? id;
  return (
    <Chip
      variant="muted"
      size="sm"
      {...(onRemover && {
        action: "remove" as const,
        actionLabel: `Remover ${nome}`,
        onAction: onRemover,
        /* O X só no hover: remover é raro, e em todo chip pesava. */
        revealAction: true,
      })}
    >
      {onAbrir ? (
        <button
          type="button"
          className="cursor-pointer rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={onAbrir}
        >
          {nome}
        </button>
      ) : (
        nome
      )}
    </Chip>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="text-[10px] font-medium tracking-wide text-muted-foreground">{children}</p>;
}

function ResumoDoSquad({
  squad,
  mesa,
  onAbrirAgente,
  audience,
  audienceSlug,
  onAbrirCliente,
  onRemover,
  onMudarAudiencia,
  entregavelDesenhado,
  mission,
  onChangeMission,
  clientesNaColuna = false,
}: {
  squad: ExpertSquad;
  mesa: LugarDaMesa[];
  /** O clique no card da mesa: troca o painel pelo agente, ou, na ficha
      `somenteResumo`, abre o diálogo nele. Ausente = o card é só leitura. */
  onAbrirAgente?: (expertId: string) => void;
  audience?: AudienceLike;
  audienceSlug?: string | null;
  /** Presente = a personalização está ligada e cada tag de cliente abre, no painel, a
      camada deste squad para aquele cliente (spec 2026-09-22 §5.3). */
  onAbrirCliente?: (tenantId: string) => void;
  /** Presente = o card do template abre este conteúdo num diálogo. */
  entregavelDesenhado?: ReactNode;
  /** Presente = a associação se edita aqui, em rascunho: o menu "Associar a
      clientes" escreve nele, e o cabeçalho da ficha grava ou descarta. */
  onMudarAudiencia?: (audience: Audience) => void;
  /** Presente = quem vê pode desassociar: o X dos chips escreve no rascunho. */
  onRemover?: (audience: { tenantIds: string[]; allClients: boolean }) => void;
  /** O texto do rascunho enquanto se edita; ausente = mostra o do squad. */
  mission?: string;
  /** A lista dos clientes mora na coluna ao lado (o Squad Studio): a ficha fica só
      com o toggle, sem as tags nem "Associar a clientes". */
  clientesNaColuna?: boolean;
  /** Presente = a descrição é um campo. Ausente = parágrafo, só leitura. */
  onChangeMission?: (valor: string) => void;
}) {
  return (
    <div className="flex w-full flex-col gap-6">
      <section className="flex flex-col gap-2.5">
        {/* Sem rótulo nem ícone: a descrição abre a ficha logo sob o nome, e a
            mesa é a grade de cards, que se diz sozinha. */}
        {onChangeMission ? (
          <Textarea
            value={mission ?? ""}
            onChange={(e) => onChangeMission(e.target.value)}
            aria-label="Descrição do squad"
            rows={3}
            placeholder="O que este squad resolve, em uma ou duas frases"
          />
        ) : (
          <p className="text-sm text-muted-foreground">{squad.mission || "Sem descrição."}</p>
        )}
      </section>

      {audience && !clientesNaColuna && (
        <section className="flex flex-col gap-2.5">
          {/* O rótulo à esquerda e, para o mjv-admin com squad do corpus, o
              gatilho "Associar a clientes" à direita: é AQUI que a audiência
              do squad original se edita (a lista dos Espaços, `AudienceBadge`).
              Cópia em rascunho não tem gatilho: a audiência dela vive na loja. */}
          <div className="flex items-center justify-between gap-2">
            <SectionLabel>Clientes que usam</SectionLabel>
            {audienceSlug != null && (
              <AudienceBadge
                slug={audienceSlug}
                variant="button"
                /* Na ficha o menu escreve no rascunho da associação, que o
                   cabeçalho grava ou descarta (23/09). */
                {...(onMudarAudiencia && {
                  value: {
                    tenantIds: audience?.tenantIds ?? [],
                    allClients: Boolean(audience?.allClients),
                  },
                  onChange: onMudarAudiencia,
                })}
              />
            )}
          </div>
          {/* Uma tag por cliente, e não a contagem do selo: a ficha tem espaço
              para dizer QUAIS, que é o que se pergunta ao abrir um squad. Sem
              associação a linha é uma frase, como a do entregável sem
              componentes: chip vazio não diz o que falta. */}
          {/* Cada cliente é um `Chip` neutro (`muted`) com o X de remover:
              desassociar é tirar o chip, sem abrir o menu. O X
              só existe para quem grava a audiência (o mjv-admin, squad do
              corpus); para os demais o chip é só leitura. */}
          {audience.allClients ? (
            <div className="flex flex-wrap gap-1.5">
              <Chip
                variant="muted"
                size="sm"
                {...(onRemover && {
                  action: "remove" as const,
                  revealAction: true,
                  actionLabel: "Remover todos os clientes",
                  onAction: () =>
                    onRemover({ allClients: false, tenantIds: audience.tenantIds ?? [] }),
                })}
              >
                Todos os clientes
              </Chip>
            </div>
          ) : (audience.tenantIds?.length ?? 0) > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {audience.tenantIds?.map((id) => (
                <ChipDoCliente
                  key={id}
                  id={id}
                  onAbrir={onAbrirCliente && (() => onAbrirCliente(id))}
                  onRemover={
                    onRemover &&
                    (() =>
                      onRemover({
                        allClients: false,
                        tenantIds: (audience.tenantIds ?? []).filter((t) => t !== id),
                      }))
                  }
                />
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Nenhum cliente associado.</p>
          )}
        </section>
      )}

      <MesaDoSquad squad={squad} mesa={mesa} onAbrirAgente={onAbrirAgente} />

      <ProcessoDoSquad fases={squad.phases} />

      <EntregavelDoSquad squad={squad} entregavelDesenhado={entregavelDesenhado} />

    </div>
  );
}

/** Um lugar na mesa, já resolvido contra o catálogo. `skillIds` ausente = o agente entra
    com o repertório inteiro (é o caso do lead sintético, que não está em `members`). */
export interface LugarDaMesa {
  expert: Expert;
  skillIds?: string[];
}

/**
 * A mesa na ordem de exibição, com o lead à frente: a mesma regra da pilha de avatares
 * do card. O lead PODE não estar em `members`: é o caso do orquestrador sintético do
 * corpus (`orch:<slug>`), que existe como `leadId` e não como assento. Listar só
 * `members` o apagaria da ficha do time que ele conduz. Sem entrada em `members` ele
 * entra sem `skillIds`, ou seja, com o repertório inteiro. Membro que o catálogo não
 * resolve some da mesa em silêncio.
 */
export function mesaDoSquad(squad: ExpertSquad, experts: readonly Expert[]): LugarDaMesa[] {
  const skillsPorId = new Map(squad.members.map((m) => [m.expertId, m.skillIds]));
  const ids = squadExpertIds(squad);
  const ordem = ids.includes(squad.leadId)
    ? [squad.leadId, ...ids.filter((id) => id !== squad.leadId)]
    : [squad.leadId, ...ids];
  const lugares: LugarDaMesa[] = [];
  for (const id of ordem) {
    const expert = experts.find((e) => e.id === id);
    if (expert) lugares.push({ expert, skillIds: skillsPorId.get(id) });
  }
  return lugares;
}

/**
 * A mesa da ficha em cards (`AgentCard`), o lead com a coroa. A mesma na ficha do
 * acervo e na vista Squad da ficha do cliente (`FichaDoSquadParaOCliente`, 23/10).
 */
export function MesaDoSquad({
  squad,
  mesa,
  onAbrirAgente,
}: {
  squad: ExpertSquad;
  mesa: LugarDaMesa[];
  /** O clique no card; ausente = o card é só leitura. */
  onAbrirAgente?: (expertId: string) => void;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-4">
        {mesa.map(({ expert, skillIds }) => (
          <AgentCard
            key={expert.id}
            expert={expert}
            leadTitle={expert.id === squad.leadId ? squad.leadTitle : undefined}
            skillIds={skillIds}
            onClick={onAbrirAgente ? () => onAbrirAgente(expert.id) : undefined}
          />
        ))}
      </div>
    </section>
  );
}

/**
 * O processo da ficha, fase a fase (número, nome, forma e a seta até a próxima). A
 * mesma na ficha do acervo e na ficha do cliente (`FichaDoSquadParaOCliente`, nas
 * duas vistas, desde 23/10). Sem fases, não desenha nada.
 */
export function ProcessoDoSquad({ fases }: { fases?: ExpertSquad["phases"] }) {
  if (!fases || fases.length === 0) return null;
  return (
    <section className="flex flex-col gap-2.5">
      <SectionLabel>Processo</SectionLabel>
      {/* A forma da fase ganha o ÍCONE do Workflows (`formaIcon`, o mesmo
          da fila de fases do `PlanContent`) ao lado do nome: as duas telas
          mostram o mesmo dado, e ler o mesmo glifo nos dois lugares é o que
          faz a ficha e o plano falarem da mesma coisa. O desenho vem antes
          do nome e o par fica encostado na borda direita, onde o rótulo já
          estava — o glifo é o que se lê de relance descendo a coluna, e a
          palavra é quem confirma.

          Só a forma, e não a linha inteira do plano (coroa, contagem de
          agentes, checkpoint): `SquadPhaseSummary` carrega `primitive` e
          nada de quem senta, e o catálogo do motor não manda assento por
          fase. Inventar aqui o que a ficha não sabe seria mentir no glifo.

          Desde 23/09 cada fase é um CARD com a anatomia da aba de
          fase do Workflows (número em `Badge`, nome, e embaixo a forma), mas
          com o rótulo da forma escrito ao lado do ícone, truncado; em grade
          de três, com uma seta depois de cada card, até o último. A seta
          no fim da linha diz que a ordem continua na de baixo. Só leitura:
          sem hover, porque o card não abre nada. */}
      <ol aria-label="Fases do processo" className="grid grid-cols-2 gap-y-3 md:grid-cols-3">
        {fases.map((fase, i) => {
          const Forma = formaIcon(fase.primitive);
          const ultima = i === fases.length - 1;
          return (
            <li key={fase.id} className="min-w-0">
              {/* Em `xs`, sem borda nem fundo: a seção já está
                  dentro da moldura da ficha, e a seta basta para separar. A
                  seta mora na TERCEIRA coluna da primeira linha, e por isso
                  fica sempre na altura do título. O título mede o que o texto
                  mede (`max-content`, truncando quando não cabe), e a coluna da
                  seta leva o resto da célula, com a seta CENTRADA nela: fica no
                  meio do vão entre o fim do título e o número do card seguinte,
                  seja o nome curto ou longo. A grade não tem `gap-x` para o vão
                  ser um só. */}
              <div
                className={cn(
                  "grid min-w-0 items-center gap-x-1.5 gap-y-0.5 py-1",
                  ultima
                    ? "grid-cols-[auto_minmax(0,1fr)]"
                    : "grid-cols-[auto_minmax(0,max-content)_minmax(2rem,1fr)]",
                )}
              >
                <Badge variant="default" size="2xs" className="shrink-0 tabular-nums">
                  {i + 1}
                </Badge>
                <span className="min-w-0 truncate text-caption text-foreground" title={fase.name}>
                  {fase.name}
                </span>
                <span
                  className="col-start-2 flex min-w-0 items-center gap-1 text-tiny text-muted-foreground"
                  title={formaLabel(fase.primitive)}
                >
                  <Forma className="size-3 shrink-0" />
                  <span className="min-w-0 truncate">{formaLabel(fase.primitive)}</span>
                </span>
                {!ultima && (
                  <ArrowRight
                    aria-hidden="true"
                    className="col-start-3 row-start-1 size-3 shrink-0 justify-self-center text-muted-foreground"
                  />
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * Os três ícones de autoria da linha do nome (15/10): Arquivar · Excluir · Duplicar,
 * ícone com tooltip, porque só o Editar Workflow, a porta principal, guarda o texto.
 * A mesma linha na ficha do acervo e na ficha do squad para o cliente
 * (`FichaDoSquadParaOCliente`): as duas fichas são do mesmo squad, e o leitor passa
 * de uma para a outra no mesmo Studio. Cada ícone só existe com o seu handler.
 */
export function AcoesDeAutoria({
  onArchive,
  onDelete,
  onDuplicate,
}: {
  onArchive?: () => void;
  onDelete?: () => void;
  onDuplicate?: () => void;
}) {
  return (
    <>
      {onArchive && (
        <IconButton size="xs" label="Arquivar" onClick={onArchive}>
          <Archive />
        </IconButton>
      )}
      {onDelete && (
        <IconButton size="xs" label="Excluir" onClick={onDelete}>
          <Trash2 />
        </IconButton>
      )}
      {/* Duplicar é AUTORIA (uma variante do squad); dar acesso a um
          cliente é a seção Clientes, no squad original. A seta
          "Duplicar para outro cliente" existiu na manhã de 22/09 e
          saiu no mesmo dia: ensinava a copiar para distribuir, e a
          cópia vive na loja, some no F5 e vira dois squads para
          manter. */}
      {onDuplicate && (
        <IconButton size="xs" label="Duplicar" onClick={onDuplicate}>
          <Copy />
        </IconButton>
      )}
    </>
  );
}

/**
 * A seção Entregável da ficha: o template e os componentes no card da aba
 * Entregável (`CatalogCard`), sem o rodapé de contagens e sem clique: aqui é
 * leitura. O template vem primeiro, com o que ele entrega; depois, um card por
 * componente escolhido. Sem componentes a seção mostra só o template: a frase "a
 * forma está declarada, mas o time não escolheu componentes" saiu. Sem
 * `deliverable` (o feed da vitrine, o catálogo do seed) não desenha nada.
 *
 * Mora aqui e na ficha do squad para o cliente, que até 21/10 mostrava a
 * mecânica (a grade de agentes por fase) sem o produto.
 */
export function EntregavelDoSquad({
  squad,
  entregavelDesenhado,
}: {
  squad: ExpertSquad;
  /** Presente = o card do template abre este conteúdo num diálogo. */
  entregavelDesenhado?: ReactNode;
}) {
  const componentes = squad.deliverable?.modules ?? [];
  const template = templateDaForma(squad.deliverable?.form);
  const [vendoEntregavel, setVendoEntregavel] = useState(false);
  if (!squad.deliverable || !(template || componentes.length > 0 || !squad.deliverable.form)) return null;

  return (
        <section className="flex flex-col gap-2.5">
          <SectionLabel>Entregável</SectionLabel>
          {template || componentes.length > 0 ? (
            <CatalogGrid>
              {template && (
                <CatalogCard
                  icon={<LayoutTemplate />}
                  name={template.nome}
                  description={template.descricao}
                  /* Com o entregável desenhado à mão (Studio), o card abre o
                     bloco 4 do Workflows num diálogo, e o olho aparece no hover.
                     Sem ele, o card segue só leitura. */
                  {...(entregavelDesenhado != null && {
                    label: `Ver o entregável ${template.nome}`,
                    onClick: () => setVendoEntregavel(true),
                    aside: (
                      <Eye
                        aria-hidden="true"
                        className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/catalog-card:opacity-100 group-focus-visible/catalog-card:opacity-100"
                      />
                    ),
                  })}
                />
              )}
              {componentes.map((componente) => (
                <CatalogCard
                  key={componente.slug}
                  icon={<Blocks />}
                  name={componente.name}
                  description={descricaoDoComponente(componente.slug)}
                />
              ))}
            </CatalogGrid>
          ) : (
            <p className="text-sm text-muted-foreground">
              Sem forma declarada: a sessão entrega o texto da síntese.
            </p>
          )}
          {template && entregavelDesenhado != null && (
            <Dialog open={vendoEntregavel} onOpenChange={setVendoEntregavel}>
              <DialogContent className="flex max-h-[88vh] max-w-6xl flex-col gap-4 overflow-hidden sm:max-w-6xl">
                <DialogHeader>
                  <DialogTitle>{template.nome}</DialogTitle>
                  <DialogDescription>{template.descricao}</DialogDescription>
                </DialogHeader>
                <div className="min-h-0 flex-1 overflow-y-auto">{entregavelDesenhado}</div>
              </DialogContent>
            </Dialog>
          )}
        </section>
  );
}

/** A descrição de um componente, do mesmo retrato do corpus que dá o nome dele
    (`modulos-corpus.json`, o `descricao` do `modulo.yaml`). Fora do retrato, vazia. */
function descricaoDoComponente(slug: string): string {
  return loadModulosCorpus().modulos[slug]?.descricao ?? "";
}
