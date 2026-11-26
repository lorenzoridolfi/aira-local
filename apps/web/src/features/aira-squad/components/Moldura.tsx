import { Fragment, useSyncExternalStore, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@aira/ui/components/breadcrumb";
import { Button } from "@aira/ui/components/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
} from "@aira/ui/components/context-menu";
import { IconButton } from "@aira/ui/components/icon-button";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { cn } from "@/lib/utils";

/**
 * A moldura das bibliotecas (Squads, Workflows, Agentes, Dossiês, Métodos,
 * Entregável): o cabeçalho sobre a coluna do conteúdo, a `Coluna` à esquerda,
 * e o conteúdo numa moldura em L (`rounded-tl-xl border-l border-t`)
 * que é também o limite entre as duas colunas.
 *
 * Uma só desde 15/09: eram quatro cópias do mesmo grid, e o que mudava numa
 * não chegava às outras. A coluna entra fechada (desde 16/09), menos onde
 * ela guarda a navegação da vista (`abertaAoEntrar`, o sumário do Workflows),
 * até a pessoa mexer no chevron: dali em diante vale a escolha dela, em todas
 * as abas (`lembrarColuna`, 20/10).
 */
export function Moldura({
  header,
  topo,
  trilha,
  acoesDaTrilha,
  arvore,
  arvoreLabel = "Biblioteca",
  menu,
  abertaAoEntrar,
  lateral,
  aberto,
  painel,
  children,
}: {
  header: ReactNode;
  /** Na linha do chevron da coluna: as abas `Plano · Code` do Workflows. */
  topo?: ReactNode;
  /** A `Trilha` da seção, na primeira linha do CONTEÚDO, sob o cabeçalho
      (usuário, 18/09: na coluna ela vivia limitada aos 420px e truncava; no
      conteúdo tem a largura da tela). Alinha com a linha do chevron. */
  trilha?: ReactNode;
  /** Ações na ponta direita da linha da trilha: as que agem sobre a SELEÇÃO do
      conteúdo (o Excluir dos squads marcados em Arquivados, 07/10). As ações da
      seção inteira (criar, enviar) seguem no cabeçalho. */
  acoesDaTrilha?: ReactNode;
  /** Sem árvore (Diretrizes, os Arquivados vazios), a coluna fica, vazia, na largura
      que a pessoa escolheu: até 20/10 ela caía no rail sem o chevron, e quem vinha de
      uma aba com a coluna aberta a via fechar sozinha. */
  arvore?: ReactNode;
  /** O `aria-label` da coluna ("Pastas da biblioteca"). */
  arvoreLabel?: string;
  /** Itens do menu de contexto da coluna inteira. */
  menu?: ReactNode;
  abertaAoEntrar?: boolean;
  /** Uma `Coluna` montada por quem tem estado próprio de recolher (a lista de agentes). */
  lateral?: ReactNode;
  /** O segundo nível: a `ColunaDoAberto` do item escolhido na coluna, sob a
      trilha e à esquerda do conteúdo (o repertório do agente, os documentos do
      dossiê, os métodos do modo). Ausente, o conteúdo tem a linha inteira. */
  aberto?: ReactNode;
  /** Um painel à direita do conteúdo, da borda de cima da moldura até o pé: a
      trilha e o conteúdo ficam à esquerda dele. É a ficha de prévia dos
      Componentes (usuário, 18/09: "coloque esse sidebar encostando na linha");
      dentro do conteúdo ele começava abaixo da linha da trilha. */
  painel?: ReactNode;
  children: ReactNode;
}) {
  const linhaDaTrilha = (trilha || acoesDaTrilha) && (
    <div className="flex h-12 shrink-0 items-center px-4">
      {trilha}
      {acoesDaTrilha && <div className="ml-auto flex items-center gap-2">{acoesDaTrilha}</div>}
    </div>
  );
  const conteudo = aberto ? (
    <div className="flex min-h-0 min-w-0 flex-1">
      {aberto}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </div>
  ) : (
    children
  );
  return (
    <div className="grid h-full min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)]">
      {/* `[&>div]:border-b-0`: o limite de baixo é a borda da moldura do conteúdo. */}
      <div className="col-start-2 row-start-1 min-w-0 [&>div]:border-b-0">{header}</div>
      {lateral ? (
        <div className="col-start-1 row-start-2 flex min-h-0">{lateral}</div>
      ) : (
        <Coluna
          label={arvoreLabel}
          topo={topo}
          menu={menu}
          abertaAoEntrar={abertaAoEntrar}
          className="col-start-1 row-start-2"
        >
          {arvore}
        </Coluna>
      )}
      <div
        data-trilha={trilha ? "" : undefined}
        className={cn(
          "group/moldura col-start-2 row-start-2 flex min-h-0 min-w-0 overflow-hidden rounded-tl-xl border-l border-t border-border",
          painel ? "flex-row" : "flex-col",
        )}
      >
        {painel ? (
          <>
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              {linhaDaTrilha}
              {conteudo}
            </div>
            {painel}
          </>
        ) : (
          <>
            {linhaDaTrilha}
            {conteudo}
          </>
        )}
      </div>
    </div>
  );
}

/**
 * O topo do PRIMEIRO bloco do conteúdo, o que vem logo abaixo da trilha
 * (usuário, 18/09: "a mesma distância que tem acima quero abaixo"). A linha
 * da trilha mede 48px com o texto no meio, e o texto não sobe nem desce
 * porque está na altura do chevron da coluna: ela já deixa embaixo o mesmo
 * respiro que deixa em cima. O `p-6` do bloco somava 24px a isso, e o texto
 * ficava mais longe dos cards que da borda.
 *
 * Por isso o bloco declara este token ao lado do seu `p-6` (ou `pt-6`), e
 * ele só age sob uma `Moldura` COM trilha: sem trilha (o Workflows) ou fora
 * da moldura (a ficha do squad no diálogo da biblioteca) vale o `p-6`.
 * Zero, e não os 2px do anel de foco do card (`ring-2`): com eles o texto
 * ficava 2,8px mais longe dos cards que da borda (medido em 18/09), e a área
 * de rolagem corta só o lado de cima do anel da primeira fileira.
 *
 * Só o primeiro bloco: o que vem depois de outro (a grade sob a barra de
 * grupos de personas) guarda o próprio respiro.
 */
export const SOB_A_TRILHA = "group-data-[trilha]/moldura:pt-0";

/* Aberta, a coluna tem a mesma largura em toda aba, desde 20/10. Até ali ela
   acompanhava o conteúdo entre 260 e 420px (Squads abria com 318, Agentes com
   323, Dossiês com 262), e trocar de aba ou de sub-aba andava com as abas do
   cabeçalho; o nome que não cabe trunca. 264 é a do Dossiês, a mais regular das
   bibliotecas, na grade de 8. O que anima são os limites, e não a largura, que é
   `fit-content`. */
const ABERTA = "min-w-[264px] max-w-[264px]";
const RAIL = "min-w-[64px] max-w-[64px]";

/* A escolha do chevron vale para TODAS as colunas, desde 20/10: trocar de aba ou de
   sub-aba não a desfaz. Uma chave só, e não uma por tela: cada aba monta a sua
   `Coluna`, e era isso que a fazia voltar fechada. No storage, para valer também
   depois do F5. `null` = ninguém mexeu no chevron, e aí vale a regra de entrada. */
const CHAVE_DA_COLUNA = "aira:coluna-aberta";
const ouvintesDaColuna = new Set<() => void>();
/* Só quando o storage recusa (aba privada, bloqueio): a escolha vale até o F5. */
let colunaSemStorage: boolean | null = null;

function lerColuna(): boolean | null {
  try {
    const valor = window.localStorage.getItem(CHAVE_DA_COLUNA);
    return valor === null ? null : valor === "1";
  } catch {
    return colunaSemStorage;
  }
}

/** Grava a escolha da pessoa no chevron e avisa as colunas montadas. */
export function lembrarColuna(aberta: boolean) {
  try {
    window.localStorage.setItem(CHAVE_DA_COLUNA, aberta ? "1" : "0");
  } catch {
    colunaSemStorage = aberta;
  }
  ouvintesDaColuna.forEach((ouvir) => ouvir());
}

/** A escolha lembrada: `true` aberta, `false` recolhida, `null` nenhuma ainda. */
export function useColunaLembrada(): boolean | null {
  return useSyncExternalStore(
    (ouvir) => {
      ouvintesDaColuna.add(ouvir);
      return () => {
        ouvintesDaColuna.delete(ouvir);
      };
    },
    lerColuna,
    () => null,
  );
}

/**
 * A coluna que recolhe: a linha do chevron (48px, com o `topo` à esquerda) e
 * o conteúdo rolando embaixo. A largura anima; o conteúdo desbota em vez de
 * desmontar, para o chevron não saltar.
 *
 * `children` como função recebe `recolhida` e não desbota: é o caso de quem
 * tem o que mostrar no rail (a lista de agentes deixa os rostos).
 */
export function Coluna({
  label,
  topo,
  menu,
  abertaAoEntrar = false,
  recolhida: recolhidaProp,
  onRecolhidaChange,
  className,
  children,
}: {
  label: string;
  topo?: ReactNode;
  menu?: ReactNode;
  /** Sem escolha lembrada ainda, entra aberta. */
  abertaAoEntrar?: boolean;
  /** Controlado (opcional): quem tem política própria de quando recolher, e que
      então decide também o que lembrar (a lista de agentes). */
  recolhida?: boolean;
  onRecolhidaChange?: (recolhida: boolean) => void;
  className?: string;
  children?: ReactNode | ((recolhida: boolean) => ReactNode);
}) {
  const lembrada = useColunaLembrada();
  const recolhida = recolhidaProp ?? (lembrada === null ? !abertaAoEntrar : !lembrada);
  const alternar = () => {
    if (recolhidaProp === undefined) lembrarColuna(recolhida);
    onRecolhidaChange?.(!recolhida);
  };
  const comRail = typeof children === "function";
  const desbota = !comRail && recolhida;

  const aside = (
    <aside
      aria-label={label}
      className={cn(
        "flex h-full w-fit shrink-0 flex-col overflow-hidden transition-[min-width,max-width] duration-300 ease-in-out",
        recolhida ? RAIL : ABERTA,
        className,
      )}
    >
      <div className="flex h-12 shrink-0 items-center gap-2 px-3">
        {topo && (
          /* `max-w-0`, e não só `opacity-0`: transparente ele ainda empurraria o
             chevron. E anima: a trilha também dá a largura da coluna, e sumir de
             uma vez fazia a coluna saltar antes de recolher. */
          <div
            className={cn(
              "flex min-w-0 flex-1 items-center transition-[max-width,opacity] duration-300 ease-in-out",
              recolhida ? "max-w-0 overflow-hidden opacity-0" : "max-w-[420px] opacity-100",
            )}
            inert={recolhida}
            aria-hidden={recolhida}
          >
            {topo}
          </div>
        )}
        {/* Só o verbo, sem o que recolhe (desde 18/09): era "Recolher
            biblioteca", "Recolher agentes", "Recolher sumário". Em toda aba, até na
            que não tem lista: é o mesmo estado, e o chevron fica no mesmo lugar. */}
        <IconButton
          label={recolhida ? "Expandir" : "Recolher"}
          variant="ghost"
          size="xs"
          tooltipSide="right"
          aria-expanded={!recolhida}
          onClick={alternar}
          className="ml-auto"
        >
          {recolhida ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
        </IconButton>
      </div>
      <ScrollArea
        className={cn("min-h-0 flex-1 transition-opacity duration-300", desbota && "pointer-events-none opacity-0")}
        inert={desbota}
        aria-hidden={desbota}
      >
        {/* Na largura da coluna aberta: ao recolher, o rail recorta em vez de refluir. */}
        <div className="min-w-[264px] px-3 pb-3">
          {typeof children === "function" ? children(recolhida) : children}
        </div>
      </ScrollArea>
    </aside>
  );

  if (!menu) return aside;
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{aside}</ContextMenuTrigger>
      <ContextMenuContent className="w-48">{menu}</ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * O segundo nível da navegação: a coluna do item aberto na `Coluna`, que entra
 * pela prop `aberto` da `Moldura`. Existe só enquanto há item aberto, e quem a
 * monta não devolve nada sem ele.
 *
 * Nasceu no Agentes (08/09), com o repertório do agente escolhido, e virou peça
 * em 18/09, quando Dossiês e Métodos trocaram o acordeão da coluna por ela
 * (usuário: "o sidebar abrindo no seu segundo nível lateralmente, assim como
 * está em agentes"). O acordeão empurrava as outras pastas para baixo do que
 * abriu; aqui a coluna da esquerda não se mexe e o que abriu vem ao lado.
 *
 * `label` é o nome do item aberto: é dele que a coluna fala. O topo é o do
 * primeiro bloco sob a trilha (`SOB_A_TRILHA`), na altura do conteúdo ao lado.
 * Sem traço à direita (usuário, 18/09): a linha acesa e o respiro já separam a
 * coluna do conteúdo, e o traço cortava a moldura em duas.
 */
export function ColunaDoAberto({ label, children }: { label: string; children: ReactNode }) {
  return (
    <aside
      aria-label={label}
      className="flex h-full w-[260px] shrink-0 flex-col overflow-hidden"
    >
      <ScrollArea className="min-h-0 flex-1">
        <div className={cn("px-3 pb-3 pt-6", SOB_A_TRILHA)}>{children}</div>
      </ScrollArea>
    </aside>
  );
}

export interface Passo {
  rotulo: string;
  /** Volta a este nível. O último passo é onde se está: não é botão, e dispensa. */
  onClick?: () => void;
}

/* Até 18/09 cada passo parava em 20 caracteres (`max-w-[17ch]`, usuário,
   16/09), porque a trilha vivia na coluna de 420px. No conteúdo ela tem a
   largura da tela, e o teto saiu; o `truncate` fica para o nome que ainda
   assim não couber. */
const ROTULO = "truncate";

/**
 * A trilha da seção (usuário, 16/09): a contagem, o recorte e o item aberto
 * ("23 agentes / 16 especialistas / Analista de Mercado"). Cada passo antes
 * do último volta ao seu nível. Vivia no topo da coluna; desde 18/09 é a
 * primeira linha do conteúdo (`trilha` da `Moldura`). `Breadcrumb` do DS com
 * os passos em `Button` ghost xs, o mesmo botão da volta de um drill-in.
 */
export function Trilha({ passos }: { passos: Passo[] }) {
  return (
    <Breadcrumb className="min-w-0">
      <BreadcrumbList className="flex-nowrap gap-0 text-caption sm:gap-0">
        {passos.map((passo, i) => (
          <Fragment key={i}>
            {i > 0 && <BreadcrumbSeparator className="text-muted-foreground/60">/</BreadcrumbSeparator>}
            <BreadcrumbItem className="min-w-0">
              {i < passos.length - 1 && passo.onClick ? (
                <BreadcrumbLink asChild>
                  <Button variant="ghost" size="xs" className="min-w-0 text-muted-foreground" onClick={passo.onClick}>
                    <span className={ROTULO}>{passo.rotulo}</span>
                  </Button>
                </BreadcrumbLink>
              ) : (
                <BreadcrumbPage className={cn(ROTULO, "mx-2.5")}>{passo.rotulo}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  );
}
