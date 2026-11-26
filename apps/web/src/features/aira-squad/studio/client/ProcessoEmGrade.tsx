import { useId, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, CircleCheck, Globe } from "lucide-react";

import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@aira/ui/components/hover-card";
import { IconButton } from "@aira/ui/components/icon-button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";
import { cn } from "@/lib/utils";
import { CrownBadge } from "../../components/CrownBadge";
import { avatarSrcByName } from "../../lib/expert-avatar";
import { OrchestratorMark } from "../compose/page/Faces";
import type { ModuleFace, PhaseModuleInfo } from "../compose/page/phase-module";
import { CELULA_VAZIA, type CelulaDoCliente } from "../../lib/use-comportamentos";
import { buscaDe, buscaDoAgente, fontesDa, temFonte } from "../compose/sections/busca-na-web";
import { seatRows } from "../compose/sections/phase-seats";
import { temConducao, textoDaConducao } from "../compose/sections/OrchestratorTaskDialog";
import type { BuscaDoAgente, StudioPhase, StudioRecipeRole } from "../lib/studio-types";
import { ResumoDaFase } from "../plan/ResumoDaFase";

/** O que a marca de uma célula mostra: de onde vem o texto e o texto. */
export interface TarefaDaCelula {
  rotulo: string;
  texto: string;
}

/** A célula de um agente numa fase, para o popup do cliente (a tarefa e a busca). */
export interface AlvoDaCelula {
  faseId: string;
  /** "Fase N · nome", como o cartão diz. */
  fase: string;
  face: ModuleFace;
  /** A tarefa do squad para ele ali (a específica, ou a da fase quando ele a herda): o
      que o popup abre quando o cliente ainda não tem a dele. */
  tarefaDoSquad: TarefaDaCelula;
  /** A busca do squad para ele ali; `null` quando ele não busca. */
  buscaDoSquad: BuscaDoAgente | null;
}

/* Os agentes são um PAINEL fixo à esquerda, fora da moldura das fases (23/10), como a
   lista de agentes do Studio: aberto na largura da coluna das bibliotecas (264px), com
   rosto e nome; recolhido no rail de 64px, só com os rostos e o nome no tooltip. Fixo
   porque com oito fases a grade rola, e quem rola precisa continuar vendo de quem é a
   linha. A largura anima como a da `Coluna` da `Moldura`. */
const PAINEL =
  "sticky left-0 z-10 transition-[width,min-width,max-width] duration-300 ease-in-out";
const PAINEL_ABERTO = "w-[264px] min-w-[264px] max-w-[264px]";
const PAINEL_NO_RAIL = "w-16 min-w-16 max-w-16";
/* O `pl-5` põe o centro do rosto (24px) no centro do rail (64px), aberto ou não: o
   rosto não anda ao recolher, só o nome some. */
const LINHA_DO_PAINEL = "py-1.5 pl-5 pr-3 text-left font-normal";
/* Só o mínimo, 112px (23/10, com o nome da fase em `text-xs`): sem largura própria, as
   colunas das fases dividem a largura da ficha entre si, e abaixo disso a grade rola. */
const COLUNA_DA_FASE = "min-w-28";
/* O fundo da ficha, para o painel que se vê transparente mas cobre o que rola por baixo
   dele: o da página e o `--card` por cima, que é translúcido. */
const FUNDO_DA_FICHA = "[background:linear-gradient(var(--card),var(--card)),var(--background)]";

/**
 * As bordas de uma célula das fases. A moldura é desenhada pelas próprias células, e não
 * por uma caixa em volta da tabela, porque os números das fases ficam FORA dela, numa
 * linha acima, e precisam rolar junto com as colunas. Por fora, a borda cheia; por
 * dentro, a variante clara do DS (`border-border/60`, a dos `divider` das páginas de
 * catálogo). A tabela é `border-separate`: no modelo colapsado a borda é da tabela, não
 * da célula. A moldura começa na primeira fase (`coluna` 1): o painel dos agentes fica
 * fora dela desde 23/10.
 *
 * A célula `transparente` deixa a ficha aparecer por trás: a vazia (o agente não está
 * na fase), que é o mesmo rebaixo da linha de quem não participa em "Quem participa", e
 * a grade se lê em duas camadas de relance; e o cabeçalho das fases, que é rótulo, não
 * dado.
 */
function bordas({
  coluna,
  colunas,
  topo,
  base,
  transparente = false,
}: {
  coluna: number;
  colunas: number;
  topo: boolean;
  base: boolean;
  transparente?: boolean;
}) {
  const primeira = coluna === 1;
  const ultima = coluna === colunas - 1;
  return cn(
    transparente ? "bg-transparent" : "bg-popover",
    topo && "border-t border-t-border",
    primeira && "border-l border-l-border",
    ultima ? "border-r border-r-border" : "border-r border-r-border/60",
    base ? "border-b border-b-border" : "border-b border-b-border/60",
    topo && primeira && "rounded-tl-lg",
    topo && ultima && "rounded-tr-lg",
    base && primeira && "rounded-bl-lg",
    base && ultima && "rounded-br-lg",
  );
}

/**
 * O processo do squad na aba do cliente, em grade só de leitura: cada agente numa
 * linha, como uma raia, e as fases nas colunas, da esquerda para a direita, com o mesmo
 * resumo da fila do Workflows (`ResumoDaFase`, compacto). A célula de quem participa
 * é o rosto, que no mouse e no foco abre o cartão com a tarefa que vale (a do cliente,
 * ou a do squad: a própria ou a da fase, quando ele a herda) e a busca, e no clique abre
 * o popup das DUAS coisas que a fase configura por agente no "Quem participa" do
 * Workflows, na versão do cliente (`onEditar`). Ao lado do rosto, só marcas: o check
 * quando o cliente mudou a tarefa ou a busca, e o globo pequeno quando o agente busca
 * na web ali. Até 23/10 toda célula tinha também o globo como botão, que abria um
 * segundo popup, e a grade virava uma fileira de globos apagados. O processo não se
 * grava aqui: ele se edita no Workflows, que tem a validação e o Publicar.
 *
 * O orquestrador é a primeira linha, com a coroa, e marca as fases em que AGE: as que
 * são só dele (triagem, síntese) e as em que tem condução escrita. Nas outras ele
 * conduz sem instrução própria, e marcar todas as linhas seria ruído.
 *
 * As linhas dos agentes são as de "Quem participa" (`seatRows`): a mesma ordem, a mesma
 * conta de quem está na fase. A versão do cliente é por fase, como a tarefa e a busca
 * do Workflows, e por isso mora na célula, e não ao lado do nome: até 20/10 havia ali
 * um botão de regras do cliente para o agente, valendo em toda fase e em todo squad;
 * de 20/10 à tarde de 21/10 a célula abria um "comportamento", um adendo à tarefa.
 * Os nomes são um painel fixo à esquerda, fora da moldura das fases, que recolhe nos
 * rostos pelo chevron, como a lista de agentes do Studio (23/10; até então eram a
 * primeira coluna da tabela, dentro da moldura). A moldura começa na primeira fase, e
 * a borda dela é o que separa o agente das fases ao rolar.
 *
 * Substitui o painel do Workflows em só leitura (19/10 a 20/10) e, no mesmo dia, a
 * grade com as fases nas linhas: com os agentes no topo, os botões das regras viravam
 * uma fila horizontal competindo com os nomes, e as fases só do orquestrador pareciam
 * vazias.
 */
/** O rodapé do cartão da célula quando o clique abre o Workflows (no acervo, e no cliente
    enquanto a v4 não guarda a célula dele). */
export const GESTO_DO_WORKFLOWS = "Clique para editar a tarefa e a busca na web no Workflows.";

export function ProcessoEmGrade({
  fases,
  resumoDasFases,
  roles,
  occupants,
  orchestratorTitle = "",
  nomeDoCliente = "",
  celulaDe = () => CELULA_VAZIA,
  onEditar,
  gestoDoClique,
}: {
  /** As fases em ordem de exibição (`fasesEmOrdem`). */
  fases: StudioPhase[];
  /** `describePhase` de cada uma, no mesmo índice de `fases`. */
  resumoDasFases: PhaseModuleInfo[];
  roles: StudioRecipeRole[];
  occupants: Record<string, ModuleFace[]>;
  /** Como o orquestrador se chama neste squad; vazio cai em "Orquestrador". */
  orchestratorTitle?: string;
  /** Para quem a versão é escrita; vai no cartão da célula. Ausente = a grade do
      acervo, no Squad Studio, sem versão de cliente. */
  nomeDoCliente?: string;
  /** O registrado para o agente na fase (a tarefa e a busca do cliente); a célula
      vazia quando não há. */
  celulaDe?: (faseId: string, face: ModuleFace) => CelulaDoCliente;
  onEditar: (alvo: AlvoDaCelula) => void;
  /** O rodapé do cartão da célula de agente quando o clique não escreve para o cliente
      (no acervo, ele abre o Workflows). Ausente = "Clique para definir… para <cliente>". */
  gestoDoClique?: string;
}) {
  const orquestrador = orchestratorTitle.trim() || "Orquestrador";
  const avatarDoOrquestrador = avatarSrcByName(orquestrador);
  /* O rosto dele é o mesmo da linha e da célula; sem arte, o anel duplo de reserva. Em
     todo lugar ele leva o ponto âmbar no canto (23/10): no rosto de 24px a coroa não
     cabe, e é o ponto que diz quem conduz, inclusive no rail, onde o nome some. */
  const rostoDoOrquestrador = (
    <span className="relative flex shrink-0">
      {avatarDoOrquestrador ? <Rosto src={avatarDoOrquestrador} /> : <OrchestratorMark size="md" />}
      <CrownBadge size="ponto" aria-hidden className="absolute -right-0.5 -top-0.5" />
    </span>
  );
  /* Roles e occupants não mudam de fase para fase: a primeira dá as linhas, e sem
     fase os assentos e rostos dão a mesma lista. */
  const linhas = seatRows(fases[0]?.spec ?? { participants: [] }, roles, occupants);
  const porFase = fases.map((fase) => new Map(seatRows(fase.spec, roles, occupants).map((r) => [r.key, r])));
  const tituloDaFase = (i: number) => `Fase ${i + 1} · ${resumoDasFases[i]?.title ?? fases[i].spec.name}`;
  const colunas = fases.length + 1;
  /* O painel entra fechado, nos rostos (23/10), e o chevron é só desta grade: a escolha
     lembrada da `Coluna` (`lembrarColuna`) é a da coluna de squads ao lado, e abrir uma
     não abre a outra. */
  const [recolhido, setRecolhido] = useState(true);
  const painel = cn(PAINEL, recolhido ? PAINEL_NO_RAIL : PAINEL_ABERTO, FUNDO_DA_FICHA);

  const doOrquestrador = (i: number): TarefaDaCelula | null => {
    const spec = fases[i].spec;
    const conducao = textoDaConducao(spec).trim();
    if (conducao) return { rotulo: "Condução específica", texto: conducao };
    if (temConducao(spec) || resumoDasFases[i]?.seats === 0) return { rotulo: "Tarefa da fase", texto: spec.task ?? "" };
    return null;
  };
  const doAgente = (i: number, key: string): TarefaDaCelula | null => {
    const linha = porFase[i].get(key);
    if (!linha?.participates) return null;
    return linha.task.trim()
      ? { rotulo: "Tarefa específica", texto: linha.task }
      : { rotulo: "Tarefa da fase", texto: fases[i].spec.task ?? "" };
  };

  return (
    /* A grade ocupa a largura da ficha (23/10): a tabela é `w-full`, e o que sobra vai
       para as colunas das fases, que só têm mínimo; o painel dos agentes tem largura
       fixa e não cresce. Abaixo do mínimo de todas, a grade rola (`min-w-max`). */
    <div className="w-full overflow-x-auto">
      <table className="w-full min-w-max border-separate border-spacing-0 text-small" aria-label="Agentes por fase">
        <thead>
          {/* Os números das fases, fora da moldura e alinhados à esquerda da coluna. A
              célula fixa cobre o que rola por baixo dela com o fundo da ficha. Escondida
              do leitor de tela: a marca já diz "fase N" no nome. */}
          <tr aria-hidden>
            <td className={painel} />
            {fases.map((fase, i) => (
              <td key={fase.phaseId} className={cn(COLUNA_DA_FASE, "px-2 pb-1.5 text-left")}>
                <Badge variant="default" size="2xs" className="tabular-nums">
                  {i + 1}
                </Badge>
              </td>
            ))}
          </tr>
          <tr>
            {/* O cabeçalho do painel é só o chevron, como a linha de cima da `Coluna`:
                "Agente" fica para o leitor de tela, que lê a coluna pelo cabeçalho. */}
            <th scope="col" className={cn(painel, "px-3 py-2 align-bottom font-normal")}>
              <span className="sr-only">Agente</span>
              <span className="flex justify-end">
                <IconButton
                  label={recolhido ? "Expandir" : "Recolher"}
                  variant="ghost"
                  size="xs"
                  tooltipSide="right"
                  aria-expanded={!recolhido}
                  onClick={() => setRecolhido((r) => !r)}
                >
                  {recolhido ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
                </IconButton>
              </span>
            </th>
            {/* O título pelo topo e os ícones na base: o compacto reserva as duas linhas
                do título, e os ícones de toda fase caem na mesma altura. */}
            {fases.map((fase, i) => (
              <th
                key={fase.phaseId}
                scope="col"
                className={cn(
                  COLUNA_DA_FASE,
                  bordas({ coluna: i + 1, colunas, topo: true, base: false, transparente: true }),
                  "px-2 py-2 text-left align-top font-normal",
                )}
              >
                <ResumoDaFase info={resumoDasFases[i]} spec={fase.spec} compacto />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr data-orchestrator>
            <th scope="row" className={cn(painel, LINHA_DO_PAINEL)}>
              <NomeNoPainel
                rosto={rostoDoOrquestrador}
                nome={orquestrador}
                recolhido={recolhido}
                extra={
                  /* A coroa, a mesma da linha dele em "Quem participa". */
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <CrownBadge size="md" role="img" aria-label="Conduz as fases" />
                    </TooltipTrigger>
                    <TooltipContent side="top">Conduz as fases</TooltipContent>
                  </Tooltip>
                }
              />
            </th>
            {fases.map((fase, i) => {
              const tarefa = doOrquestrador(i);
              return (
                <td
                  key={fase.phaseId}
                  className={cn(
                    COLUNA_DA_FASE,
                    bordas({ coluna: i + 1, colunas, topo: false, base: linhas.length === 0, transparente: !tarefa }),
                    "h-10 p-0",
                  )}
                >
                  {tarefa && (
                    <MarcaDaTarefa
                      quem={orquestrador}
                      rosto={rostoDoOrquestrador}
                      nomeAcessivel={`${orquestrador} conduz a fase ${i + 1}`}
                      fase={tituloDaFase(i)}
                      tarefa={tarefa}
                      /* O orquestrador conduz, não busca: o globo é de quem busca
                         (21/10), e no cabeçalho da coluna o `ResumoDaFase` já diz
                         que a fase busca. */
                      busca={null}
                      cliente={nomeDoCliente}
                      gesto="A condução do orquestrador é do squad, igual para todo cliente."
                    />
                  )}
                </td>
              );
            })}
          </tr>
          {linhas.map((linha, l) => {
            const nome = linha.face?.name ?? "Assento vago";
            const base = l === linhas.length - 1;
            return (
              <tr key={linha.key} data-addr={linha.addr}>
                <th scope="row" className={cn(painel, LINHA_DO_PAINEL)}>
                  <NomeNoPainel
                    rosto={<Rosto src={linha.face?.avatarSrc} />}
                    nome={nome}
                    vago={!linha.face}
                    recolhido={recolhido}
                  />
                </th>
                {fases.map((fase, i) => {
                  const tarefaDoSquad = doAgente(i, linha.key);
                  const face = linha.face;
                  const celula = face && tarefaDoSquad ? celulaDe(fase.phaseId, face) : CELULA_VAZIA;
                  const buscaDoSquad = buscaDe(fase.spec, linha.addr) ? buscaDoAgente(fase.spec, linha.addr) : null;
                  /* O que vale para o cliente: a versão dele, quando há; senão a do squad. */
                  const tarefa: TarefaDaCelula | null =
                    tarefaDoSquad && celula.tarefa.trim()
                      ? { rotulo: `Tarefa para ${nomeDoCliente}`, texto: celula.tarefa }
                      : tarefaDoSquad;
                  const buscaDoCliente = celula.busca !== null;
                  const busca = buscaDoCliente ? (temFonte(celula.busca) ? celula.busca : null) : buscaDoSquad;
                  const alvo: AlvoDaCelula | null =
                    face && tarefaDoSquad
                      ? { faseId: fase.phaseId, fase: tituloDaFase(i), face, tarefaDoSquad, buscaDoSquad }
                      : null;
                  return (
                    <td
                      key={fase.phaseId}
                      className={cn(COLUNA_DA_FASE, bordas({ coluna: i + 1, colunas, topo: false, base, transparente: !tarefa }), "h-10 p-0")}
                    >
                      {tarefa && (
                        <MarcaDaTarefa
                          quem={nome}
                          rosto={<Rosto src={linha.face?.avatarSrc} />}
                          nomeAcessivel={`${nome} participa da fase ${i + 1}`}
                          fase={tituloDaFase(i)}
                          tarefa={tarefa}
                          tarefaDoCliente={tarefa !== tarefaDoSquad}
                          busca={busca}
                          buscaDoCliente={buscaDoCliente}
                          cliente={nomeDoCliente}
                          gesto={alvo ? gestoDoClique : undefined}
                          onClick={alvo ? () => onEditar(alvo) : undefined}
                        />
                      )}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Uma linha do painel dos agentes: o rosto e o nome, e o `extra` à direita (a coroa do
 * orquestrador). Recolhido, o nome e o extra desbotam e o painel os recorta, como a
 * `LinhaDeAgente` da lista do Studio, e o nome passa ao tooltip do rosto. O texto fica
 * no DOM nos dois estados: é o cabeçalho da linha para o leitor de tela.
 */
function NomeNoPainel({
  rosto,
  nome,
  vago = false,
  recolhido,
  extra,
}: {
  rosto: ReactNode;
  nome: string;
  vago?: boolean;
  recolhido: boolean;
  extra?: ReactNode;
}) {
  const esconde = cn("transition-opacity duration-300 ease-out", recolhido && "pointer-events-none opacity-0");
  return (
    <span className="flex min-h-7 items-center gap-2 overflow-hidden">
      {recolhido ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="flex shrink-0">{rosto}</span>
          </TooltipTrigger>
          <TooltipContent side="right">{nome}</TooltipContent>
        </Tooltip>
      ) : (
        rosto
      )}
      <span
        title={recolhido ? undefined : nome}
        className={cn("min-w-0 flex-1 truncate text-caption", vago && "text-muted-foreground", esconde)}
      >
        {nome}
      </span>
      {extra && (
        <span className={cn("flex shrink-0", esconde)} inert={recolhido} aria-hidden={recolhido}>
          {extra}
        </span>
      )}
    </span>
  );
}

/** O rosto, no painel dos agentes e na célula; sem arte, o anel tracejado do assento
    vago. */
function Rosto({ src }: { src?: string | null }) {
  return src ? (
    <img src={src} alt="" className="size-6 shrink-0 rounded-full bg-muted" />
  ) : (
    <span aria-hidden className="size-6 shrink-0 rounded-full border border-dashed border-border" />
  );
}

/**
 * A marca de quem age na fase: um botão que ocupa o vão da célula e acende inteiro no
 * hover, com o rosto e duas marcas pequenas ao lado: o check cheio (o mesmo do
 * `IconeDeInstrucao` com texto) quando o cliente mudou a tarefa ou a busca, e o globo
 * aceso quando o agente busca na web nesta fase (a busca do cliente ou a do squad). Com
 * `onClick`, o clique é dele (o popup da tarefa e da busca, na célula do agente); sem,
 * o clique abre o cartão, como o mouse. O cartão com a tarefa
 * é um `HoverCard` como o do `UsedByMenu`, mas controlado: abre no mouse e no foco,
 * como ele, e também no clique, para quem não tem mouse. O texto vai ainda numa
 * descrição escondida, porque o cartão do Radix não chega ao leitor de tela. A busca
 * (a do cliente ou a do squad) entra no cartão.
 */
function MarcaDaTarefa({
  quem,
  rosto,
  nomeAcessivel,
  fase,
  tarefa,
  tarefaDoCliente = false,
  busca,
  buscaDoCliente = false,
  cliente,
  gesto: gestoDaCelula,
  onClick,
}: {
  quem: string;
  rosto: ReactNode;
  nomeAcessivel: string;
  fase: string;
  /** A tarefa que vale: a do cliente ou a do squad. */
  tarefa: TarefaDaCelula;
  tarefaDoCliente?: boolean;
  /** A busca que vale (a do cliente ou a do squad); `null` = não busca. */
  busca: BuscaDoAgente | null;
  /** A busca é a do cliente (inclusive a que não busca). */
  buscaDoCliente?: boolean;
  /** O nome do cliente, para o cartão dizer para quem o clique escreve. */
  cliente: string;
  /** O rodapé do cartão, quando a célula não é a de um agente com rosto. */
  gesto?: string;
  onClick?: () => void;
}) {
  const [aberta, setAberta] = useState(false);
  const descricao = useId();
  const texto = tarefa.texto.trim() || "Esta fase ainda não tem tarefa escrita.";
  /* O que o clique faz, dito no cartão: a célula não tem outra marca de que abre algo. */
  const gesto =
    gestoDaCelula ??
    (onClick ? `Clique para definir a tarefa e a busca na web para ${cliente}.` : "Assento vago: ninguém senta aqui ainda.");
  const pergunta = busca?.pergunta.trim() ?? "";
  const sites = busca && fontesDa(busca).length > 0 ? `Fontes: ${fontesDa(busca).join(", ")}.` : "";
  const fraseDaWeb = busca
    ? buscaDoCliente
      ? `Busca na web nesta fase, para ${cliente}.`
      : FRASE_DA_WEB_NA_GRADE
    : buscaDoCliente
      ? `Não busca na web nesta fase, para ${cliente}.`
      : "";
  const extras = [
    fraseDaWeb &&
      [fraseDaWeb, pergunta ? `Pergunta de busca: ${pergunta}` : null, sites || null].filter(Boolean).join(" "),
    gesto,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <HoverCard open={aberta} onOpenChange={setAberta} openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          /* A célula inteira é o alvo: o hover acende o retângulo, e o canto arredondado
             da célula da ponta passa para o botão (`rounded-[inherit]`). */
          className="size-full justify-center rounded-[inherit] px-2 focus-visible:ring-inset"
          aria-label={nomeAcessivel}
          aria-describedby={descricao}
          aria-haspopup={onClick ? "dialog" : undefined}
          /* Sem ação própria, o clique só abre: alternar fecharia o cartão que o mouse
             acabou de abrir. Fecha-se saindo, com Escape ou clicando fora. */
          onClick={onClick ?? (() => setAberta(true))}
        >
          {/* O rosto fica sempre no centro da célula (23/10), e as marcas saem dele para
              a direita, fora do fluxo: com ou sem check e globo, os rostos de uma coluna
              caem na mesma vertical. */}
          <span className="relative flex shrink-0">
            {rosto}
            {(tarefaDoCliente || buscaDoCliente || busca) && (
              <span className="absolute top-1/2 left-full ml-1 flex -translate-y-1/2 items-center gap-1">
                {(tarefaDoCliente || buscaDoCliente) && <CircleCheck aria-hidden className="text-success" />}
                {busca && <Globe aria-hidden className="size-3 text-info" />}
              </span>
            )}
          </span>
        </Button>
      </HoverCardTrigger>
      <span id={descricao} className="sr-only">
        {tarefa.rotulo}: {texto} {extras}
      </span>
      <HoverCardContent side="bottom" className="flex w-80 flex-col gap-1.5 p-3 text-left">
        <p className="text-caption font-medium text-foreground">{quem}</p>
        <p className="flex items-center gap-1 text-tiny text-muted-foreground">
          {tarefaDoCliente && <CircleCheck aria-hidden className="size-3 text-success" />}
          {fase} · {tarefa.rotulo}
        </p>
        <p className="max-h-64 overflow-y-auto whitespace-pre-line text-caption text-foreground">{texto}</p>
        {fraseDaWeb && (
          <div className="grid gap-1 border-t border-border/60 pt-1.5">
            <p className="flex items-center gap-1 text-tiny text-muted-foreground">
              <Globe aria-hidden className={cn("size-3", busca && "text-info")} />
              {fraseDaWeb}
            </p>
            {/* A pergunta é o que separa fonte específica de resumo genérico; sem ela, a
                busca é livre dentro da tarefa, e a grade diz isso. */}
            {busca && (
              <p className="max-h-40 overflow-y-auto whitespace-pre-line text-caption text-foreground">
                {pergunta || "Busca livre, dentro da tarefa."}
              </p>
            )}
            {sites && <p className="text-tiny text-muted-foreground">{sites}</p>}
          </div>
        )}
        <p className="border-t border-border/60 pt-1.5 text-tiny text-muted-foreground">{gesto}</p>
      </HoverCardContent>
    </HoverCard>
  );
}

/** A marca é de QUEM busca (`leitura.web` como lista, 21/10), não da fase inteira. A
    ressalva "O motor ainda não busca" saiu no mesmo dia: a grade diz o que o
    squad faz, não o estado do motor. */
const FRASE_DA_WEB_NA_GRADE = "Busca na web nesta fase.";
