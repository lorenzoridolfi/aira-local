import type { ReactNode } from "react";
import { Hand, MessageSquare, MessageSquareX, X } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { IconButton } from "@aira/ui/components/icon-button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@aira/ui/components/tooltip";
import { cn } from "@/lib/utils";
import { HUB_CHAT_OFFSET, HUB_CHAT_WIDTH } from "../types";
import { VEU_DO_GATE } from "../lib/textos-da-fila";

/**
 * A anatomia do canvas, extraída para ser REUSADA em vez de recriada. Ela é: um
 * header de 12 de altura cuja região esquerda tem a largura exata da coluna de
 * chat (o vinco do header continua o vinco da janela), a coluna de chat que anima
 * de 470px a 0 sem desmontar, e o corpo do canvas — onde uma árvore de 260px
 * desliza do mesmo jeito.
 *
 * Quem usa hoje: o compor do Estúdio (o header e o corpo), o editor de agente (o
 * toggle do chat) e o fluxo mock da biblioteca (`DeliveryCanvas`, a árvore). A
 * sessão (`CanvasView`) saiu em 23/10 para o `CanvasComJanela` de
 * `components/shared/arquivos` (spec `2026-10-23-arquivos` §4.1), e leva daqui só
 * o `CanvasChatToggle` e o `VeuDeValidacao`.
 *
 * O que fica FORA daqui de propósito: o conteúdo. O header do compor sabe de
 * salvar e publicar — o frame não sabe disso.
 */

/** Largura da árvore do canvas — a mesma nas três telas. */
export const CANVAS_TREE_WIDTH = "w-[260px]";

export function CanvasHeaderFrame({
  chatCollapsed = false,
  keepChatWidth = false,
  chatSide = "left",
  left,
  center,
  right,
  borderless = false,
}: {
  /** Chat recolhido: a região esquerda encolhe junto e perde o divider. */
  chatCollapsed?: boolean;
  /** Com o chat recolhido, a região esquerda guarda a largura da coluna e perde
      só o divider: o toggle, o histórico e as abas ficam onde estavam quando o
      chat abre e fecha. Sem isso, recolher fazia o nav andar uns 150px, e o
      toggle saía de baixo do cursor. Opcional porque o compor passa
      `chatCollapsed` para dizer que NÃO há chat, e lá a região tem de encolher. */
  keepChatWidth?: boolean;
  /** Sem a linha embaixo do header. O Squad Studio (compor) tira a linha, a
      pedido do usuário em 2026-09-11; a sessão e os arquivos do motor mantêm. */
  borderless?: boolean;
  /** De que lado o chat está no corpo. Com o chat à DIREITA não há região
      espelhada: o vinco do header nasceu para continuar o vinco da coluna de
      chat, e do outro lado ele apontaria para nada. O header vira uma barra
      contínua, e o toggle do chat vai junto das ações. */
  chatSide?: "left" | "right";
  /** Região alinhada à coluna de chat (opener, nome, ações da coluna). */
  left: ReactNode;
  /** Região centrada na BARRA INTEIRA. Ela existe porque centrar com `mx-auto`
      dentro da região da direita centraria no espaço que SOBRA — o grupo andaria
      de lado toda vez que uma ação aparecesse ou sumisse (o "Ver N pendências"
      do compor é exatamente esse caso). Aqui os dois lados são `flex-1` sobre
      basis 0: eles dividem a sobra em partes iguais, então o centro cai no meio
      da barra, e quando o espaço acaba os lados ENCOLHEM em vez de sobrepor —
      que é o que um centro absoluto faria. Opcional: sem ela o header segue
      sendo as duas regiões de sempre. */
  center?: ReactNode;
  /** Região alinhada ao canvas (ações à direita). */
  right?: ReactNode;
}) {
  const espelhaChat = chatSide === "left" && !chatCollapsed;
  const reservaChat = chatSide === "left" && (!chatCollapsed || keepChatWidth);
  const temCentro = center !== undefined && center !== null;
  return (
    <header
      className={cn(
        /* `@container/header`: quem monta a barra decide pela LARGURA DELA, e
           não pela da janela, o que cabe. Com a sidebar aberta a barra perde
           256px que a viewport não vê, e o compor troca as abas pelo menu
           abaixo de `@4xl/header`. O `@container` sem nome da região da
           direita segue valendo para o `@sm:` do header da sessão. */
        "@container/header sticky top-0 z-40 shrink-0 bg-background/80 backdrop-blur-sm",
        !borderless && "border-b border-border",
      )}
    >
      {/* Sem px no row: o padding vive nas seções (pl-4 no chat, pr-4 no canvas)
          pra a seção de chat bater exatamente na coluna de chat do corpo (que
          não tem padding) — assim o border-r do header continua o vinco da
          janela do chat sem desalinhar. */}
      <div className="flex h-12 items-center gap-2 sm:gap-4">
        <div
          className={cn(
            "flex min-w-0 items-center gap-2 pl-4",
            /* Só com centro: aí os dois lados precisam dividir a sobra em
               partes IGUAIS, que é o que põe o centro no meio da barra. Com
               a largura da coluna reservada a esquerda é fixa, e as duas
               coisas não podem valer ao mesmo tempo. */
            temCentro && !reservaChat && "flex-1",
            reservaChat && cn(HUB_CHAT_WIDTH, "shrink-0"),
            // O vinco só existe com a coluna aberta embaixo para ele continuar.
            espelhaChat && "border-r border-border/50",
          )}
        >
          {left}
        </div>
        {temCentro && <div className="flex shrink-0 items-center">{center}</div>}
        {right !== undefined && right !== null && (
          <div
            className={cn(
              "@container flex min-w-0 flex-1 items-center pr-4",
              temCentro && "justify-end",
            )}
          >
            {right}
          </div>
        )}
      </div>
    </header>
  );
}

/** Recolher/mostrar a coluna de chat. Mora na extremidade direita da região
    esquerda do header — o mesmo canto nas três telas que têm chat. */
export function CanvasChatToggle({
  collapsed,
  onToggle,
  className,
}: {
  collapsed: boolean;
  onToggle: () => void;
  /** Só para quem precisa esticar o alvo de toque (o header da sessão, que
      roda em totem, usa 44px). O padrão é a proporção do próprio `icon-xs` —
      esticar sem motivo dá um container maior que o ícone, visível no hover. */
  className?: string;
}) {
  // Só o verbo (usuário, 18/09), como o chevron das colunas das bibliotecas.
  const label = collapsed ? "Mostrar" : "Recolher";
  /* O ícone é o do chat, não uma seta (23/10): o balão com X fecha a coluna e o
     balão sozinho a traz de volta, o mesmo par na sessão, no contexto do cliente
     e no editor de agente. Sem seta, o lado da coluna não muda o ícone. */
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={onToggle}
          aria-label={label}
          className={className}
        >
          {collapsed ? <MessageSquare /> : <MessageSquareX />}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

export function CanvasChatPane({
  collapsed = false,
  side = "left",
  children,
}: {
  collapsed?: boolean;
  /** Lado em que a coluna mora — decide de que lado fica o vinco. */
  side?: "left" | "right";
  children: ReactNode;
}) {
  return (
    <div
      data-slot="canvas-chat-pane"
      className={cn(
        /* Mesma curva e mesma duração do `Sheet` do DS: a coluna e os módulos
           laterais abrem na mesma tela, e dois tempos diferentes leem como dois
           sistemas. `ease-in-out` com 300ms era o default do componente.

           `overflow-hidden`, como no `CanvasTreePane` logo abaixo: em `w-0` a
           camada de clip ainda desenha o `border-l` de 1px, e esse fio ficava
           1px além da direita da janela. Um pixel de transbordo horizontal acende
           a barra horizontal do documento; a barra come 6px da altura útil; e o
           `h-dvh` do layout, que conta a janela inteira, passa a não caber — daí
           a barra VERTICAL que aparecia sem nada para rolar. */
        "relative min-h-0 shrink-0 overflow-hidden transition-[width] duration-500 ease-[cubic-bezier(0.32,0.72,0,1)]",
        collapsed ? "w-0" : HUB_CHAT_WIDTH,
      )}
    >
      {/* Camada de clip: a largura anima para 0 e oculta o conteúdo sem
          desmontar — preserva mensagens e estado do chat ao reabrir. O toggle
          de recolher/mostrar vive no header. */}
      <div
        className={cn(
          "absolute inset-0 overflow-hidden bg-muted/30",
          side === "left" ? "border-r border-border/50" : "border-l border-border/50",
        )}
      >
        <div className={cn("flex h-full min-h-0 flex-col", HUB_CHAT_WIDTH)}>{children}</div>
      </div>
    </div>
  );
}

export function CanvasTreePane({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  return (
    /* Mesmo motion do painel do chat: a largura anima e a camada de clip segura
       o conteúdo em 260px, então nada reflui durante os 300ms. Montada nas duas
       abas (é o que permite animar em vez de aparecer do nada); `inert` tira a
       versão recolhida do foco e do leitor de tela. O overflow-hidden do
       wrapper corta o border-r da camada de clip em w-0 — sem ele sobraria um
       fio de 1px na aba sem árvore. */
    <div
      className={cn(
        "relative min-h-0 shrink-0 overflow-hidden transition-[width] duration-300 ease-in-out",
        open ? CANVAS_TREE_WIDTH : "w-0",
      )}
      inert={!open}
    >
      <div className="absolute inset-0 overflow-hidden border-r border-border">
        <aside className={cn("flex h-full min-h-0 flex-col", CANVAS_TREE_WIDTH)}>
          {children}
        </aside>
      </div>
    </div>
  );
}

/**
 * O véu do gate: a mesma receita da camada dos modais do DS (`dialog.tsx`), montado só
 * enquanto há gate, posicionado por quem o monta (`className`: o `CanvasShell` o põe da
 * coluna do chat até a borda; a janela da sessão, em `inset-0` dentro dela). Só escurece,
 * não bloqueia: o documento em validação segue rolável por baixo, porque é lendo-o que
 * se responde. O alerta pulsante em cima diz por que a tela escureceu e para onde ir.
 */
export function VeuDeValidacao({
  onResponder,
  onFechar,
  segundaLinha,
  className,
}: {
  /** O `Responder` do cartão: leva a pessoa à pergunta no chat. Sem ele, o cartão só avisa. */
  onResponder?: () => void;
  /** O X do cartão: tira o véu sem ir ao chat. Sem ele o cartão não tem X. */
  onFechar?: () => void;
  /** Quem espera esta validação para começar, quando há sessão do cliente na fila. */
  segundaLinha?: string | null;
  className?: string;
}) {
  return (
    <div
      data-slot="canvas-veil"
      className={cn("pointer-events-none absolute z-50 bg-black/60 animate-in fade-in-0 duration-300", className)}
    >
      {/* Um cartão com cara de modal, centrado na área coberta (não na página: o
          chat, onde se responde, fica de fora do véu). Não é o `Dialog` do DS de
          propósito: sem foco preso e sem bloquear o scroll, porque a pessoa responde
          lendo o documento que está por baixo. O véu não recebe clique
          (`pointer-events-none`); só o cartão recebe, para o `Responder` e o X
          funcionarem. */}
      <div className="pointer-events-auto absolute left-1/2 top-1/2 flex w-[320px] max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-4 rounded-xl border border-border bg-background p-6 text-center shadow-2xl">
        {/* O X no canto, como o dos modais do DS (`dialog.tsx`, top-4 right-4). Diz o
            objeto, porque a janela da sessão tem o seu próprio Fechar na barra. */}
        {onFechar && (
          <IconButton label="Fechar aviso" size="xs" onClick={onFechar} className="absolute right-3 top-3 text-muted-foreground">
            <X />
          </IconButton>
        )}
        {/* Só o ícone pulsa: o cartão fica parado para o texto ser lido. */}
        <span
          aria-hidden
          className="flex size-11 items-center justify-center rounded-full bg-warning/15 animate-pulse [animation-duration:2.4s]"
        >
          <Hand className="size-5 text-warning" />
        </span>
        <span role="status" className="flex flex-col gap-1">
          <span className="text-body font-semibold text-foreground">{VEU_DO_GATE}</span>
          {segundaLinha && <span className="text-small text-muted-foreground">{segundaLinha}</span>}
        </span>
        {onResponder && (
          <Button size="sm" onClick={onResponder}>
            Responder
          </Button>
        )}
      </div>
    </div>
  );
}

export function CanvasShell({
  header,
  chat,
  chatCollapsed = false,
  chatSide = "left",
  veil = false,
  onVeilRespond,
  onVeilClose,
  children,
}: {
  header: ReactNode;
  /** Coluna de chat — interação contínua ao lado do que está aberto. Ausente =
      a tela não tem chat (o Squad Studio, desde 2026-09-11: "a IA não vai ter
      uso" ali), e o corpo é só o canvas. */
  chat?: ReactNode;
  chatCollapsed?: boolean;
  /** De que lado a coluna de chat fica. O padrão é a esquerda (a sessão e os
      arquivos do motor); o compor a põe à direita, porque lá o canvas é um
      trilho que se lê da esquerda para a direita e o chat cortava o começo. */
  chatSide?: "left" | "right";
  /** Véu sobre o canvas, o mesmo escuro dos modais: a sessão parou e espera a
      pessoa no chat (o gate HITL). Só escurece, não bloqueia: o documento em
      validação segue rolável por baixo, porque é lendo-o que se responde. */
  veil?: boolean;
  /** O `Responder` do cartão do véu: leva a pessoa à pergunta no chat (abre a
      coluna se estiver recolhida e põe o card do gate em foco). Quem o liga
      também tira o véu, para o documento ficar legível. Sem ele o cartão só
      avisa, sem botão. */
  onVeilRespond?: () => void;
  /** O X do cartão do véu: tira o véu sem ir ao chat, para a pessoa ler os
      documentos antes de responder. Sem ele o cartão não tem X. */
  onVeilClose?: () => void;
  /** O canvas: o que a tela existe para mostrar. */
  children: ReactNode;
}) {
  const painelDeChat =
    chat === undefined ? null : (
      <CanvasChatPane collapsed={chatCollapsed} side={chatSide}>
        {chat}
      </CanvasChatPane>
    );
  /* `w-0` além do `min-w-0`: sem base zerada, o mínimo do conteúdo do canvas
     sobe pela árvore de flex até o <main> do AppSidebar, que não tem
     min-width — e quem ganha barra horizontal é a PÁGINA, não o painel que
     devia rolar. Com a base em zero, o flex-1 é quem manda e o transbordo fica
     onde há tratamento para ele. */
  const canvas = <div className="relative min-h-0 w-0 min-w-0 flex-1">{children}</div>;

  /* O véu vive na raiz do shell, e não no canvas, para cobrir também a parte do
     cabeçalho que fica sobre o canvas (desde 07/10): da borda de
     cima até o pé, a partir da coluna do chat. Nas capturas do Playwright (07/10)
     o véu não aparecia sobre a aba Arquivos, com todo estilo computado certo e o
     hit-test no topo, enquanto um nó idêntico injetado por script aparecia:
     conferir na tela, não no print. */
  const comChat = chat !== undefined && !chatCollapsed;
  const veu = veil && (
    <VeuDeValidacao
      onResponder={onVeilRespond}
      onFechar={onVeilClose}
      className={cn(
        "inset-y-0",
        chatSide === "left" ? "right-0" : "left-0",
        chatSide === "left" ? (comChat ? HUB_CHAT_OFFSET.left : "left-0") : comChat ? HUB_CHAT_OFFSET.right : "right-0",
      )}
    />
  );

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col bg-background font-sans">
      {header}
      {veu}
      <div className="flex min-h-0 flex-1">
        {chatSide === "left" ? (
          <>
            {painelDeChat}
            {canvas}
          </>
        ) : (
          <>
            {canvas}
            {painelDeChat}
          </>
        )}
      </div>
    </div>
  );
}
