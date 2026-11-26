import { useEffect, useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import type { PanelImperativeHandle } from "react-resizable-panels";
import { PanelLeftClose } from "lucide-react";
import { IconButton } from "@aira/ui/components/icon-button";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@aira/ui/components/resizable";
import { cn } from "@/lib/utils";

/**
 * O canvas com uma janela ao lado do chat (camada D da spec `2026-10-23-arquivos`), a
 * anatomia que nasceu no `/client-context` e que o Espaço e a sessão recebem: a coluna
 * do chat à esquerda, com o header de 48px no topo dela, e a janela, um cartão com 8px
 * de margem do topo ao pé, que se arrasta pela margem da esquerda (o `Resizable` do DS),
 * cresce quando o chat recolhe e se fecha por quem está dentro dela (`fechar`), deixando
 * o chat com a página. Sem botão de expandir.
 *
 * O header vem em partes (`HeaderDoCanvas`), porque ele muda de casa: com o chat aberto
 * é `[logo][titulo][fim]` no topo da coluna; recolhido o chat, ele some com a coluna, o
 * `logo` vai para a linha do título da coluna da janela e o `fim` para a barra de quem
 * está dentro (na sessão, logo depois do nome, à esquerda; no contexto, na ponta da barra
 * do arquivo, no lugar do X). Até 23/10 o header virava uma barra de cima e a janela
 * descia um degrau, e o usuário viu duas barras empilhadas; o `titulo` fica de fora
 * enquanto o chat está recolhido, porque não cabe na coluna de 260px. Por isso a janela
 * não se fecha com o chat recolhido, nem o chat recolhe com a janela fechada.
 *
 * Recolher o chat é opcional (`chatRecolhivel`): só a sessão, que fecha o chat ao disparar
 * o squad e o reabre no gate, precisa disso. No contexto do cliente e no Espaço fechar o
 * chat não existe (desde 23/10): sem a prop, nem o botão nem o arrasto o recolhem.
 * Quem recolhe o chat por código (a sessão) usa o `ref` (`CanvasComJanelaHandle`) e fica
 * sabendo do estado por `onChatRecolhidoChange`, que o botão, o arrasto e o handle avisam.
 * Recolher o chat com a janela fechada reabre a janela, senão a tela ficaria vazia.
 *
 * `JanelaComArvore` é o par de dentro da janela, árvore e arquivo, com a divisa.
 */

/* Em pixels, como o `react-resizable-panels` lê número: o chat nasce com os 470px do
   `HUB_CHAT_WIDTH`, e abaixo dos mínimos o painel arrastado se recolhe. */
const CHAT = { inicial: 470, minimo: 320 };
const JANELA_MINIMA = 480;
const ARVORE = { inicial: 260, minimo: 200, maximo: 480 };
const ARQUIVO_MINIMO = 240;

/* O movimento dos painéis. A biblioteca troca o tamanho num quadro só; a transição de
   `flex-grow` fica ligada apenas enquanto um botão abre ou fecha (nunca no arrasto, que
   ficaria atrasado em relação ao ponteiro). A curva desacelera no fim, como a das gavetas. */
const MOTION = { painel: 300 };
/* No grupo, porque a biblioteca põe a classe do painel num div de dentro e o `flex` no de fora. */
const TRANSICAO =
  "[&>[data-panel]]:transition-[flex-grow] [&>[data-panel]]:duration-300 [&>[data-panel]]:ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:[&>[data-panel]]:transition-none";

export interface ControlesDoCanvas {
  janelaFechada: boolean;
  chatRecolhido: boolean;
  mostrarJanela: () => void;
  alternarChat: () => void;
}

/** O header da página, em partes, porque ele muda de casa quando o chat recolhe. */
export interface HeaderDoCanvas {
  /** O logo que abre a sidebar; com o chat recolhido vai à linha do título da janela. */
  logo?: ReactNode;
  /** O nome da página, só com o chat aberto. */
  titulo: ReactNode;
  /** Os botões da ponta: engrenagem, o recolher do chat, o mostrar da janela. */
  fim: (controles: ControlesDoCanvas) => ReactNode;
}

export interface JanelaDoCanvas {
  /** Fecha a janela e deixa o chat com a página. Com o chat recolhido não faz nada. */
  fechar: () => void;
  chatRecolhido: boolean;
  /** As partes do header que a janela hospeda enquanto o chat está recolhido. O `titulo`
      é para quem tem largura de mostrá-lo (a barra da sessão); a coluna de 260px não tem. */
  cabecalho: { inicio: ReactNode; titulo: ReactNode; fim: ReactNode } | null;
}

/** O que a tela comanda por código: a sessão fecha o chat ao disparar e o reabre no gate. */
export interface CanvasComJanelaHandle {
  recolherChat: () => void;
  mostrarChat: () => void;
  mostrarJanela: () => void;
  fecharJanela: () => void;
}

export function CanvasComJanela({
  header,
  chat,
  janela,
  chatRecolhivel = false,
  onChatRecolhidoChange,
  ref,
}: {
  header: HeaderDoCanvas;
  chat: ReactNode;
  /** O conteúdo do cartão; quem recebe arquivo arrastado põe os `onDrag*` na própria raiz. */
  janela: (janela: JanelaDoCanvas) => ReactNode;
  /** Deixa o chat recolher, pelo `alternarChat`, pelo handle e pelo arrasto abaixo do
      mínimo. Só a sessão. */
  chatRecolhivel?: boolean;
  /** Avisa toda mudança do chat, venha do botão, do arrasto ou do handle. */
  onChatRecolhidoChange?: (recolhido: boolean) => void;
  ref?: Ref<CanvasComJanelaHandle>;
}) {
  const painelDoChat = useRef<PanelImperativeHandle | null>(null);
  const painelDaJanela = useRef<PanelImperativeHandle | null>(null);
  // Espelham o tamanho dos painéis (`onResize`), que muda pelos botões e pelo arrasto.
  const [chatRecolhido, setChatRecolhido] = useState(false);
  const [janelaFechada, setJanelaFechada] = useState(false);
  // O header só muda de casa no fim do movimento do chat, para nunca estar em dois lugares.
  const [cabecalhoNaJanela, setCabecalhoNaJanela] = useState(false);
  const [animando, setAnimando] = useState(false);
  const fimDaAnimacao = useRef<number | undefined>(undefined);
  /* Durante o movimento o conteúdo de cada painel guarda a largura que tinha e fica preso
     ao lado de onde o painel sai: ele é recortado, e não espremido nem empurrado. */
  const [travado, setTravado] = useState<{ chat?: number; janela?: number }>({});
  const conteudoDoChat = useRef<HTMLElement | null>(null);
  const conteudoDaJanela = useRef<HTMLDivElement | null>(null);
  // A largura de cada um antes de fechar, para abrir já no tamanho final.
  const larguraAntes = useRef<{ chat?: number; janela?: number }>({});
  /** Liga a transição, espera dois quadros para a classe chegar ao DOM, e só então muda o
      tamanho; ao fim, desliga a transição e solta as larguras travadas. */
  const animar = (mudar: () => void, aoTerminar?: () => void) => {
    window.clearTimeout(fimDaAnimacao.current);
    setAnimando(true);
    requestAnimationFrame(() => requestAnimationFrame(mudar));
    fimDaAnimacao.current = window.setTimeout(() => {
      setAnimando(false);
      setTravado({});
      aoTerminar?.();
    }, MOTION.painel + 40);
  };
  useEffect(() => () => window.clearTimeout(fimDaAnimacao.current), []);

  const mudarChat = (recolhido: boolean) => {
    setChatRecolhido(recolhido);
    onChatRecolhidoChange?.(recolhido);
  };

  /* Recolher o chat: ele sai pela esquerda com a largura que tinha, com o header dentro,
     e só no fim o logo e os botões aparecem na janela. Mostrar faz o caminho inverso: o
     header volta para a coluna na hora, e ela entra com ele. Chamada no estado em que já
     está, nada acontece. Com a janela fechada, ela volta no mesmo movimento. */
  const recolherChat = () => {
    if (!chatRecolhivel || chatRecolhido) return;
    larguraAntes.current.chat = conteudoDoChat.current?.offsetWidth;
    const reabrir = janelaFechada;
    setTravado({ chat: larguraAntes.current.chat, janela: reabrir ? larguraAntes.current.janela : undefined });
    mudarChat(true);
    if (reabrir) setJanelaFechada(false);
    animar(
      () => {
        if (reabrir) painelDaJanela.current?.expand();
        painelDoChat.current?.collapse();
      },
      () => setCabecalhoNaJanela(true),
    );
  };
  const mostrarChat = () => {
    if (!chatRecolhido) return;
    setCabecalhoNaJanela(false);
    setTravado({ chat: larguraAntes.current.chat });
    mudarChat(false);
    animar(() => painelDoChat.current?.expand());
  };
  // A janela sai pela direita: o conteúdo fica no lugar e o chat cresce por cima.
  const fecharJanela = () => {
    if (janelaFechada || chatRecolhido) return;
    larguraAntes.current.janela = conteudoDaJanela.current?.offsetWidth;
    setTravado({ janela: larguraAntes.current.janela });
    setJanelaFechada(true);
    animar(() => painelDaJanela.current?.collapse());
  };
  const mostrarJanela = () => {
    if (!janelaFechada) return;
    setTravado({ janela: larguraAntes.current.janela });
    setJanelaFechada(false);
    animar(() => painelDaJanela.current?.expand());
  };

  useImperativeHandle(ref, () => ({ recolherChat, mostrarChat, mostrarJanela, fecharJanela }));

  const fim = header.fim({
    janelaFechada,
    chatRecolhido,
    mostrarJanela,
    alternarChat: chatRecolhido ? mostrarChat : recolherChat,
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background font-sans">
      <ResizablePanelGroup orientation="horizontal" className={cn("min-h-0 flex-1 bg-muted/30", animando && TRANSICAO)}>
        <ResizablePanel
          id="chat"
          panelRef={painelDoChat}
          defaultSize={CHAT.inicial}
          minSize={CHAT.minimo}
          collapsible={chatRecolhivel}
          collapsedSize={0}
          groupResizeBehavior="preserve-pixel-size"
          onResize={(tamanho) => {
            // No arrasto o header muda de casa na hora; nos botões, quem decide é o fim do
            // movimento. E só quando o chat abre ou fecha de fato.
            const recolhido = tamanho.asPercentage === 0;
            if (animando || recolhido === chatRecolhido) return;
            mudarChat(recolhido);
            setCabecalhoNaJanela(recolhido);
          }}
          className="flex min-h-0 flex-col overflow-hidden"
          /* O painel põe `overflow: auto` inline, que vence a classe: o `absolute` de dentro
             da conversa escapava do ScrollArea e o painel rolava junto, com a barra nativa
             sempre à vista no canto. Quem rola é só a conversa. */
          style={{ overflow: "hidden" }}
        >
          <section
            ref={conteudoDoChat}
            inert={chatRecolhido}
            style={travado.chat ? { width: travado.chat, flex: "none" } : undefined}
            className={cn("flex h-full min-h-0 flex-col", !janelaFechada && "border-r border-border/50")}
          >
            {/* O header da coluna do chat: os botões são `xs`, como nos outros headers do
                canvas, e o nome tem a medida do nome da sessão (`NomeDaSessao`). O fio de
                baixo e o fundo valem com a janela aberta ou fechada. */}
            {!cabecalhoNaJanela && (
              <header className="flex h-12 shrink-0 items-center gap-1 border-b border-border bg-background/80 pr-3 pl-4 backdrop-blur-sm">
                {header.logo}
                <div className="ml-1 min-w-0 flex-1 truncate px-2 text-xs font-medium text-foreground">{header.titulo}</div>
                {fim}
              </header>
            )}
            {chat}
          </section>
        </ResizablePanel>

        {/* A alça é a própria margem de 8px à esquerda da janela: transparente, com o fio
            do meio acendendo ao passar o mouse. */}
        <ResizableHandle className={cn("w-2 bg-transparent after:w-0.5 after:rounded-full hover:after:bg-primary/40", janelaFechada && "hidden")} />

        <ResizablePanel
          id="janela"
          panelRef={painelDaJanela}
          minSize={JANELA_MINIMA}
          collapsible
          collapsedSize={0}
          onResize={(tamanho) => {
            const fechada = tamanho.asPercentage === 0;
            if (!animando && fechada !== janelaFechada) setJanelaFechada(fechada);
          }}
          className={cn("flex min-h-0 flex-col overflow-hidden", !janelaFechada && "py-2 pr-2", travado.janela && "items-end")}
        >
          <div
            ref={conteudoDaJanela}
            inert={janelaFechada}
            style={travado.janela ? { width: travado.janela } : undefined}
            className={cn(
              "flex min-h-0 flex-1 overflow-hidden rounded-xl border border-border bg-background shadow-sm",
              "transition-opacity duration-300 ease-out motion-reduce:transition-none",
              janelaFechada ? "opacity-0" : "opacity-100",
            )}
          >
            {janela({
              fechar: fecharJanela,
              chatRecolhido,
              cabecalho: cabecalhoNaJanela ? { inicio: header.logo, titulo: header.titulo, fim } : null,
            })}
          </div>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  );
}

/**
 * Dentro da janela: a coluna da árvore à esquerda, nos 260px da do canvas, com o título
 * (e um ícone, se quem monta quiser; o contexto não quer) e o recolher numa linha de
 * 40px, a mesma altura da barra do arquivo: com os 8px de margem da janela, o fio de
 * baixo das duas é o fio do header do chat, de 48px, e o título tem o `text-xs` do nome
 * da sessão (usuário, 23/10; a 48px tudo ficava um degrau abaixo). A coluna leva a
 * divisa à direita, para a linha do título e a árvore terem o mesmo fio. O arquivo fica
 * à direita, com a divisa arrastável como a margem da janela (200 a 480px). A coluna
 * recolhe pelo botão do título ou arrastando abaixo do mínimo (usuário, 23/10); fechada,
 * o `arquivo` recebe `mostrarArvore` e põe o botão de voltar onde fizer sentido (no
 * `/client-context`, à esquerda da barra do arquivo). O movimento é o da janela: a coluna
 * sai com a largura que tinha, recortada.
 *
 * `inicio` é o que vem antes do título (o logo, com o chat recolhido); com a coluna
 * recolhida ele passa ao `arquivo`, para ir à esquerda da barra.
 *
 * Sem `titulo` não há a linha de cima: é a sessão, cuja janela já tem a barra das abas
 * por cima da coluna, e lá o recolher mora na barra do arquivo (`recolherArvore`), com
 * o `inicio` sempre no `arquivo`.
 */
export function JanelaComArvore({
  titulo,
  icone,
  inicio,
  arvore,
  arquivo,
}: {
  titulo?: string;
  icone?: ReactNode;
  inicio?: ReactNode;
  arvore: ReactNode;
  arquivo: (controles: {
    arvoreFechada: boolean;
    mostrarArvore: () => void;
    recolherArvore: () => void;
    inicio: ReactNode;
  }) => ReactNode;
}) {
  const painel = useRef<PanelImperativeHandle | null>(null);
  const conteudo = useRef<HTMLElement | null>(null);
  const [fechada, setFechada] = useState(false);
  const [animando, setAnimando] = useState(false);
  const [travada, setTravada] = useState<number | undefined>(undefined);
  const larguraAntes = useRef<number | undefined>(undefined);
  const fimDaAnimacao = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(fimDaAnimacao.current), []);
  const animar = (mudar: () => void) => {
    window.clearTimeout(fimDaAnimacao.current);
    setAnimando(true);
    requestAnimationFrame(() => requestAnimationFrame(mudar));
    fimDaAnimacao.current = window.setTimeout(() => {
      setAnimando(false);
      setTravada(undefined);
    }, MOTION.painel + 40);
  };
  const recolher = () => {
    if (fechada) return;
    larguraAntes.current = conteudo.current?.offsetWidth;
    setTravada(larguraAntes.current);
    setFechada(true);
    animar(() => painel.current?.collapse());
  };
  const mostrar = () => {
    if (!fechada) return;
    setTravada(larguraAntes.current);
    setFechada(false);
    animar(() => painel.current?.expand());
  };

  return (
    <ResizablePanelGroup orientation="horizontal" className={cn("min-h-0 flex-1", animando && TRANSICAO)}>
      <ResizablePanel
        id="arvore"
        panelRef={painel}
        defaultSize={ARVORE.inicial}
        minSize={ARVORE.minimo}
        maxSize={ARVORE.maximo}
        collapsible
        collapsedSize={0}
        groupResizeBehavior="preserve-pixel-size"
        onResize={(tamanho) => {
          const recolhida = tamanho.asPercentage === 0;
          if (!animando && recolhida !== fechada) setFechada(recolhida);
        }}
        className="flex min-h-0 flex-col overflow-hidden"
      >
        <aside
          ref={conteudo}
          inert={fechada}
          style={travada ? { width: travada, flex: "none" } : undefined}
          className="flex h-full min-h-0 flex-col border-r border-border"
        >
          {titulo && (
            <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border pr-2 pl-4">
              {inicio}
              {icone && <span className="shrink-0 text-muted-foreground [&_svg]:size-3.5">{icone}</span>}
              <h2 className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">{titulo}</h2>
              <IconButton label={`Recolher ${titulo.toLowerCase()}`} size="xs" className="text-muted-foreground" onClick={recolher}>
                <PanelLeftClose />
              </IconButton>
            </div>
          )}
          {arvore}
        </aside>
      </ResizablePanel>

      {/* O fio é a borda da árvore, o mesmo de antes da divisa se arrastar: a alça não
          tem largura nem cor, só a área de arrasto em volta. */}
      <ResizableHandle className="w-0 bg-transparent after:w-2" />

      <ResizablePanel id="arquivo" minSize={ARQUIVO_MINIMO} className="flex min-h-0 flex-col overflow-hidden">
        {arquivo({
          arvoreFechada: fechada,
          mostrarArvore: mostrar,
          recolherArvore: recolher,
          inicio: titulo && !fechada ? null : inicio,
        })}
      </ResizablePanel>
    </ResizablePanelGroup>
  );
}
