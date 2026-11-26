/**
 * SquadSessionsActivity — histórico REAL das sessões do motor de squad
 * (prototypes/crew-engine), exibido na aba Atividades quando CREW_ENGINE_ENABLED.
 *
 * Lista `GET /api/sessions` (mais recentes primeiro). Cada card abre a sessão na
 * URL dela (`/canvas/<id>/<aba>`) — sessão concluída reidrata o estado
 * persistido; sessão em andamento reatacha o stream ao vivo. A aba inicial sai
 * do status (`initialSessionTab`): esta lista é quem tem o status, e dentro do
 * canvas a URL é a fonte de verdade.
 *
 * Cada card tem um menu (no hover) para editar o nome, excluir, e — quando a
 * sessão falhou — rodar novamente. A encerrada é final (CAN-02/03, spec
 * `api-ai-squad-v4-pausar-sessao`): não roda de novo. Pausada ou no gate, o menu tem o
 * Editar nome e o Encerrar sessão, e na fila, o Editar nome e o Sair da fila; rodando, não
 * há ação (encerrar só depois de pausar, na sala). É o único lugar onde se encerra: a sala não tem o gesto. O estado de
 * conclusão não vira badge de conclusão: o nome da squad acionada fica num badge à esquerda
 * do rodapé; o selo (com o motivo da espera, quando há) e a data ficam à direita.
 *
 * O cliente roda uma sessão por vez, então várias sessões vivas na lista é o normal: a
 * faixa no topo resume quem tem a vez e quantas esperam, e o selo de cada card diz por quê
 * (`lib/fila-do-cliente`, `lib/textos-da-fila`).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import {
  Check,
  FileDown,
  Clock,
  Loader2,
  MessageCircleQuestion,
  MessageSquareDashed,
  MoreVertical,
  FileText,
  Pause,
  Lock,
  Pencil,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { Badge } from "@aira/ui/components/badge";
import { Button } from "@aira/ui/components/button";
import { Card, CardTitle } from "@aira/ui/components/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { Input } from "@aira/ui/components/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@aira/ui/components/select";
import { EntityCard } from "@/components/shared/EntityCard";
import { SelectCustomerState } from "@/components/shared/SelectCustomerState";
import { GLOSSARY } from "@/lib/ui/glossary";
import { AUDIT_EXPORT } from "@/lib/env";
import { cn } from "@/lib/utils";
import { useAuth, useIsMjvAdmin } from "@/providers/AuthProvider";
import { useTenant, useTenantScope } from "@/providers/TenantProvider";
import { AvisoDaFila } from "../components/AvisoDaFila";
import { EncerrarSessaoDialog } from "../components/EncerrarSessaoDialog";
import { FILA_VAZIA, lerFila, type LeituraDaFila } from "../lib/fila-do-cliente";
import { ENCERRAR, encerrarDaSessao, faixaDaBiblioteca, seloDaSessao } from "../lib/textos-da-fila";
import {
  cancelSquadSession,
  deleteSquadSession,
  getSessionLlmReport,
  getSessionLog,
  problemDetail,
  rerunSquadSession,
  listSquadSessions,
  renameSquadSession,
  type SquadSessionSummary,
  type SquadStatus,
} from "../lib/squad-engine";
import { baixarTexto } from "../lib/download";
import { displaySquadName } from "../lib/engine-squads";
import { initialSessionTab, sessionTabPath } from "../lib/session-route";
import { useAutoRefresh } from "../lib/use-auto-refresh";

/** Handler de rejeição que só avisa. Existe para o `.catch` não abrir mais uma
    função aninhada dentro do `.map` do corpo — era isso que gerava typescript:S2004
    depois da extração do `renderBody`. */
const failToast = (message: string) => () => toast.error(message);

/** Falha genérica da exportação do relatório de LLM (o 404 usa o `detail` do backend). */
const LLM_REPORT_FAIL = "Não foi possível exportar o relatório. Tente novamente.";

function prettyRecipe(recipe: string): string {
  const spaced = recipe.replaceAll(/[-_]/g, " ").trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : recipe;
}

/* Espera pelo motor depois de pedir o cancelamento. A rota só MARCA a sessão: quem
   grava `interrupted` é o worker, e ele só lê a marca no próximo ponto de parada do
   runner — entre fases, ou antes do próximo membro. O checkpoint por membro vem DEPOIS
   da chamada de LLM em voo, então a espera é da ordem de dezenas de segundos, não de
   "alguns segundos". Reler a lista uma vez logo após o POST (o que esta tela fazia) lê
   `running` toda vez. */
const CANCEL_POLL_MS = 2_000;
/** "Atualizar" automático enquanto o usuário está na página (quick 042): o status dos
    cards (na fila, em andamento, aguardando resposta) muda sem ele clicar. */
const AUTO_REFRESH_MS = 10_000;
/** Teto da observação. Estourou, paramos de olhar — o pedido segue valendo no motor, e
    o próximo "Atualizar" (ou a próxima carga da aba) mostra o desfecho. */
const CANCEL_POLL_TETO_MS = 60_000;

const UM_DIA_MS = 86_400_000;

/**
 * Quando a sessão rodou, em linguagem natural — portado do aira-demo-febraban.
 *
 * A comparação é por DIA DE CALENDÁRIO (meia-noite local), não por diferença de
 * 24h: uma sessão das 23h de ontem vista às 8h de hoje é "ontem", não "hoje".
 * Data ilegível devolve o ISO original em vez de "Invalid Date".
 */
function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;

  const now = new Date();
  const inicioDeHoje = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const inicioDeOntem = new Date(inicioDeHoje.getTime() - UM_DIA_MS);
  /* Dias de CALENDÁRIO entre as duas meia-noites.
     ⚠️ Divergência deliberada da origem: lá o cálculo é
     `(inicioDeHoje - d) / UM_DIA`, que mede até o horário da sessão e portanto
     arredonda para baixo a fração do dia — uma sessão de 3 dias atrás às 09h
     saía como "há 2 dias". Contar meia-noite a meia-noite é o que deixa este
     ramo coerente com os de "hoje" e "ontem", que já são por calendário.
     `round` e não `floor`: num dia de mudança de horário a distância entre duas
     meia-noites é de 23h ou 25h, e `floor` devolveria um dia a menos. */
  const inicioDoDiaDaSessao = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const diffDias = Math.round(
    (inicioDeHoje.getTime() - inicioDoDiaDaSessao.getTime()) / UM_DIA_MS,
  );

  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  if (d >= inicioDeHoje) return `hoje às ${hora}`;
  if (d >= inicioDeOntem) return `ontem às ${hora}`;
  if (diffDias < 7) return `há ${diffDias} dias`;
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" });
}

export interface SquadSessionCardProps {
  /** Resumo da sessão (vindo de GET /api/sessions). */
  session: SquadSessionSummary;
  /** Abre a sessão no canvas. Ignorado quando `isEditing`. */
  onOpen: () => void;
  /** Entra no modo de edição do nome. */
  onStartEdit: () => void;
  /** Roda o mesmo desafio de novo (só quando `canRerun`). */
  onRerun: () => void;
  /** Exclui a sessão. */
  onRemove: () => void;
  /** Pede para encerrar a sessão pausada ou no gate, ou para tirá-la da fila. Quem
      confirma (o diálogo) e chama o motor é o pai. */
  onCancel: () => void;
  /** Habilita "Rodar novamente" (só sessão com erro: a encerrada é final). */
  canRerun: boolean;
  /** Encerramento já pedido, aguardando o motor parar de fato. */
  isCancelling: boolean;
  /** A fila do cliente, lida da lista inteira: o selo diz o motivo da espera ("atrás da
      sessão de <nome>", "volta pela fila"). Sem ela, o selo diz só o estado. */
  fila?: LeituraDaFila;
  /** Modo de edição do nome ativo para esta sessão. */
  isEditing: boolean;
  /** Valor corrente do input de edição. */
  editValue: string;
  /** Atualiza o valor do input de edição. */
  onEditChange: (value: string) => void;
  /** Salva o nome editado. */
  onSaveEdit: () => void;
  /** Cancela a edição. */
  onCancelEdit: () => void;
  /** Baixa o log de auditoria. Ausente = o item nem aparece no menu — é como o
      pai desliga a ação quando `AUDIT_EXPORT` está off. O fetch mora lá porque
      este card, por contrato, não tem dados próprios (nem acesso ao token). */
  onDownloadLog?: () => void;
  /** Exporta o relatório de uso da LLM (`.md`). Ausente = o item nem aparece: é como o pai
      o esconde de quem não é `mjv-admin` (escondido, não desabilitado — convenção de
      `app-role.ts`). Some também com a sessão rodando, junto com o menu inteiro. */
  onExportLlmReport?: () => void;
  /** O nome de quem está com a sessão aberta, quando é OUTRA pessoa (29/10, um
      usuário por vez): o card diz "Em edição por <nome>", não abre e esconde as
      ações. Quem decide se é outra pessoa é o pai, que conhece o usuário logado. */
  lockedBy?: string | null;
}

/**
 * Card de apresentação de uma sessão de squad. Sem dados próprios: recebe a
 * sessão e os handlers/estado de edição por props. Renderiza via EntityCard
 * (primitivo canônico do grid): sem ícone; título = desafio com a receita como
 * subtítulo; rodapé com o badge da squad à esquerda e status/data à direita.
 */
export function SquadSessionCard({
  session: s,
  onOpen,
  onStartEdit,
  onRerun,
  onRemove,
  onCancel,
  canRerun,
  isCancelling,
  fila = FILA_VAZIA,
  isEditing,
  editValue,
  onEditChange,
  onSaveEdit,
  onCancelEdit,
  onDownloadLog,
  onExportLlmReport,
  lockedBy = null,
}: SquadSessionCardProps) {
  /* Ação única no canto do header: o ⋯, com o mesmo desenho nos dois casos: Editar nome em
     cima, um separador e o gesto sem volta embaixo. Com a sessão parada (pausada, no gate
     ou na fila), o gesto é Encerrar sessão ou Sair da fila; terminada, é Excluir sessão,
     e entre os dois entram rodar de novo e as exportações. Renomear vale em qualquer
     estado: o motor só troca o rótulo da sessão, sem mexer no que ela faz. Rodando, não há
     ação aqui: encerrar só existe depois de pausar, na sala, para a ação sem volta nunca
     ser o gesto com pressa. Excluir e rodar de novo não valem com a sessão viva e voltam
     sozinhos quando ela termina. */
  const gestoDeEncerrar = encerrarDaSessao(s.status);
  const selo = seloDaSessao(s, fila, { saindo: isCancelling });
  let actions: ReactNode;
  if (isEditing || lockedBy) {
    // Editando o nome, o input ocupa a linha inteira; com outra pessoa na sessão,
    // nada se faz nela daqui (nem interromper: é dela enquanto está aberta).
    actions = undefined;
  } else if (s.status === "running") {
    actions = undefined;
  } else {
    const editarNome = (
      <DropdownMenuItem
        onClick={(e) => {
          e.stopPropagation();
          onStartEdit();
        }}
      >
        <Pencil className="size-3.5" />
        Editar nome
      </DropdownMenuItem>
    );
    const separador = <DropdownMenuSeparator className="my-1 bg-border/50" />;
    const itensDaTerminada = (
      <>
        {canRerun && (
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onRerun();
            }}
          >
            <RotateCcw className="size-3.5" />
            Rodar novamente
          </DropdownMenuItem>
        )}
        {onDownloadLog && (
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onDownloadLog();
            }}
          >
            <FileText className="size-3.5" />
            Baixar auditoria
          </DropdownMenuItem>
        )}
        {onExportLlmReport && (
          <DropdownMenuItem
            onClick={(e) => {
              e.stopPropagation();
              onExportLlmReport();
            }}
          >
            <FileDown className="size-3.5" />
            Exportar relatório de LLM
          </DropdownMenuItem>
        )}
        {separador}
        <DropdownMenuItem
          variant="destructive"
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
        >
          <Trash2 className="size-3.5" />
          Excluir sessão
        </DropdownMenuItem>
      </>
    );
    actions = (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Mais ações"
            onClick={(e) => e.stopPropagation()}
          >
            <MoreVertical className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" size="xs" className="w-52">
          {editarNome}
          {gestoDeEncerrar ? (
            <>
              {separador}
              <DropdownMenuItem
                variant="destructive"
                disabled={isCancelling}
                onClick={(e) => {
                  e.stopPropagation();
                  onCancel();
                }}
              >
                <X className="size-3.5" />
                {ENCERRAR[gestoDeEncerrar].acao}
              </DropdownMenuItem>
            </>
          ) : (
            itensDaTerminada
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <EntityCard
      onClick={() => {
        if (isEditing || lockedBy) return;
        onOpen();
      }}
      /* Esmaecido e sem o gesto de abrir: o card continua no fluxo, legível, e a linha
         do rodapé diz por quê. O `EntityCard` não tem `aria-disabled`; o texto da trava
         é o que o leitor de tela lê. */
      className={cn(lockedBy && "cursor-default opacity-60")}
      actions={actions}
      title={
        isEditing ? (
          <div // NOSONAR
            className="flex w-full items-center gap-1"
            // Wrapper sem ação própria: só isola o Input do clique/tecla do item pai.
            // O Enter/Escape são tratados pelo próprio Input abaixo.
            // `role="presentation"` declara isso: o div não é um controle, não
            // entra na árvore de acessibilidade e não deve receber foco — os
            // elementos interativos de verdade são o Input e os Buttons filhos
            // (que mantêm a própria semântica). Tirar o `role` daqui trocaria o
            // S6819 (cuja sugestão, `<img alt=...>`, não se aplica a um wrapper
            // de layout) por um S6847 — div estático com onClick/onKeyDown.
            role="presentation"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Input
              value={editValue}
              onChange={(e) => onEditChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") onSaveEdit();
                if (e.key === "Escape") onCancelEdit();
              }}
              className="h-7 min-w-0 flex-1 text-sm"
              autoFocus
            />
            <Button
              size="icon-xs"
              variant="ghost"
              className="shrink-0"
              onClick={onSaveEdit}
              aria-label="Salvar"
            >
              <Check className="size-3.5" />
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              className="shrink-0"
              onClick={onCancelEdit}
              aria-label="Cancelar"
            >
              <X className="size-3.5" />
            </Button>
          </div>
        ) : (
          <div className="flex min-w-0 flex-col pr-6">
            <CardTitle size="sm" lines={2}>
              {s.challenge}
            </CardTitle>
            {/* <p className="mt-0.5 text-xs text-muted-foreground">{prettyRecipe(s.recipe)}</p> */}
          </div>
        )
      }
      footer={
        /* Duas linhas (portado do aira-demo-febraban): o status ganha linha
           própria acima do time+data. Inline e em caixa baixa ele competia com
           a data por espaço e sumia na varredura da lista. Sessão concluída não
           rende linha nenhuma — "done" é o caso comum e não precisa de rótulo. */
        <div className="flex w-full flex-col gap-1.5">
          {/* A trava vem antes do estado: é o que impede abrir, e o estado segue
              valendo (uma sessão em andamento também pode estar com alguém). */}
          {lockedBy && (
            <div className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
              <Lock className="size-2.5" />
              Em edição por {lockedBy}
            </div>
          )}
          {selo && <SeloDaSessao status={s.status} texto={selo} />}
          <div className="flex items-center justify-between">
            <Badge variant="default" className="h-4 shrink-0 px-1.5 py-0 text-[10px] font-medium">
              {displaySquadName(s.squad)}
            </Badge>
            <span className="text-[10px] tabular-nums text-muted-foreground">
              {formatWhen(s.created)}
            </span>
          </div>
        </div>
      }
    />
  );
}

/* A forma do selo por estado. Só "em andamento" gira: no gate, na pausa e na fila nada
   roda até alguém agir ou a vez chegar, então o ícone fica parado. Erro e encerrada são
   desfechos, sem ícone. */
const FORMA_DO_SELO: Partial<
  Record<SquadStatus, { icone?: ComponentType<{ className?: string }>; classe: string }>
> = {
  error: { classe: "font-medium text-destructive" },
  interrupted: { classe: "font-medium text-warning" },
  running: { icone: Loader2, classe: "text-primary" },
  awaiting: { icone: MessageCircleQuestion, classe: "text-primary" },
  paused: { icone: Pause, classe: "text-muted-foreground" },
  queued: { icone: Clock, classe: "text-muted-foreground" },
};

/** O selo de estado da sessão no card. O texto vem de `seloDaSessao`: a lista é do time
    inteiro, então ele nunca diz "você". */
function SeloDaSessao({ status, texto }: { status: SquadStatus; texto: string }) {
  const forma = FORMA_DO_SELO[status];
  const Icone = forma?.icone;
  return (
    <div className={cn("flex items-center gap-1 text-tiny", forma?.classe)}>
      {Icone && <Icone className={cn("size-2.5 shrink-0", status === "running" && "animate-spin")} />}
      <span className="min-w-0 truncate">{texto}</span>
    </div>
  );
}

/** O nome a mostrar em "Em edição por <nome>", ou `null` quando a sessão está livre ou
    a trava é do próprio usuário (a sua, noutra aba, não bloqueia). Sem nome na trava,
    "outra pessoa": o card nunca fica desabilitado sem dizer por quem. */
export function travaDeOutraPessoa(
  s: Pick<SquadSessionSummary, "lock">,
  meuId: string | undefined,
): string | null {
  if (!s.lock || s.lock.owner_sub === meuId) return null;
  return s.lock.owner_name || "outra pessoa";
}

/** O "Atualizar" com a contagem da atualização automática (quick 042/043):
    "Atualizar (10)", "(9)", … Fica num componente próprio porque a contagem
    re-renderiza a cada segundo: só o botão, não a página. Sem contagem (aba oculta,
    sem cliente, cancelamento em observação) é só "Atualizar".

    Ocupado (quick 044) = a carga da página, o clique manual ou a atualização
    automática ao zerar: "Atualizando", ícone girando e botão desativado. A contagem
    só anda fora da carga, então ela recomeça em 10 quando a carga termina. */
function RefreshButton({
  className,
  loading,
  autoEnabled,
  onAuto,
  onManual,
}: {
  className: string;
  loading: boolean;
  autoEnabled: boolean;
  onAuto: () => Promise<void>;
  onManual: () => void;
}) {
  const { secondsLeft, refreshing, reset } = useAutoRefresh(onAuto, {
    intervalMs: AUTO_REFRESH_MS,
    enabled: autoEnabled && !loading,
  });
  const busy = loading || refreshing;
  return (
    <Button
      variant="ghost"
      size="xs"
      className={className}
      onClick={() => {
        reset();
        onManual();
      }}
      disabled={busy}
      // Nome acessível sem o número: o leitor de tela não precisa ouvir cada segundo.
      aria-label={busy ? "Atualizando" : "Atualizar"}
    >
      <RefreshCw className={busy ? "animate-spin" : undefined} />
      {busy ? "Atualizando" : "Atualizar"}
      {!busy && secondsLeft !== null && <span className="tabular-nums">({secondsLeft})</span>}
    </Button>
  );
}

/* Ghost trigger dos selects de filtro — mesmo padrão do MockDeliveriesGallery/UsageFilters. */
const GHOST_TRIGGER =
  "w-auto h-7 border-transparent bg-transparent shadow-none hover:bg-accent/10 hover:border-transparent dark:hover:bg-accent/20 focus-visible:ring-0 focus-visible:border-transparent text-xs gap-1.5 px-2";

const PERIOD_OPTIONS = [
  { value: "all", label: "Todo o período" },
  { value: "7", label: "Últimos 7 dias" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
] as const;

type Period = (typeof PERIOD_OPTIONS)[number]["value"];

export function SquadSessionsActivity() {
  const navigate = useNavigate();
  // `user`: é por ele que o card sabe se a trava da sessão é de OUTRA pessoa (a sua
  // própria, numa segunda aba, não bloqueia nada).
  const { accessToken, user } = useAuth();
  const isMjvAdmin = useIsMjvAdmin();
  // Ver a nota no `CanvasView`: é o cliente selecionado que define de qual balde de
  // sessões esta biblioteca é.
  const { currentTenantId } = useTenant();
  // `mjv-admin` que ainda não escolheu cliente: sem balde de sessões para ler.
  const { deferred } = useTenantScope();
  const [sessions, setSessions] = useState<SquadSessionSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  /** Sessão com cancelamento pedido, aguardando o motor parar de fato. */
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  /** Sessão com o diálogo de encerrar (ou de sair da fila) aberto. */
  const [confirmando, setConfirmando] = useState<SquadSessionSummary | null>(null);
  const [editValue, setEditValue] = useState("");
  // Filtros (mesmo conjunto da galeria mock, mapeado pra sessão): busca no
  // desafio/receita, período pela data de criação e squad acionada.
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<Period>("all");
  const [squadFilter, setSquadFilter] = useState("all");

  const load = useCallback(async () => {
    /* Sem cliente selecionado não há de qual balde ler: lista vazia, sem erro e
       sem spinner. Buscar assim mesmo devolveria as sessões de um tenant
       arbitrário, e deixar o `loading` ligado prenderia a aba num carregamento
       que nunca termina. Escolhido o cliente, `deferred` cai e o efeito abaixo
       refaz a carga. */
    if (deferred) {
      setSessions([]);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setSessions(await listSquadSessions(accessToken, currentTenantId));
    } catch (e) {
      setError(String(e));
      setSessions([]);
    } finally {
      setLoading(false);
    }
  }, [accessToken, currentTenantId, deferred]);

  /* Carga inicial: UMA leitura por cliente (spec `library-loading-requisicao-unica`,
     LLR-05). Sem a chave, o efeito relia a cada troca de identidade do `load` — o
     double-invoke do StrictMode, o token renovado, o papel que resolve depois — e a
     aba disparava `GET /squad/v1/session` mais de uma vez ao abrir. O ref sobrevive
     ao remonte simulado do StrictMode, então a 2ª passada do efeito não busca. Sem
     token ainda, espera (segue em loading): a leitura sem Bearer cairia em 401.
     "Atualizar" e as releituras depois de mutação chamam `load` direto, por fora. */
  const loadedKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!deferred && !accessToken) return;
    const key = deferred ? "deferred" : `tenant:${currentTenantId ?? ""}`;
    if (loadedKeyRef.current === key) return;
    loadedKeyRef.current = key;
    load().catch((e) => setError(String(e)));
  }, [load, deferred, accessToken, currentTenantId]);

  /* O "Atualizar" sozinho a cada 10 s (quick 042). Silencioso: sem o spinner do botão
     e, se a leitura falhar, a lista que está na tela fica (um tropeço de rede não pode
     trocar os cards por erro a cada tique). Fica parado sem cliente ou token, e durante
     a observação de um cancelamento, que já relê a lista a cada 2 s. */
  const refreshSilently = useCallback(async () => {
    try {
      setSessions(await listSquadSessions(accessToken, currentTenantId));
    } catch {
      // Mantém o que está na tela; o próximo tique (ou o "Atualizar") tenta de novo.
    }
  }, [accessToken, currentTenantId]);
  const autoRefreshEnabled = !deferred && !!accessToken && cancellingId === null;

  const startEdit = useCallback((s: SquadSessionSummary) => {
    setEditingId(s.id);
    setEditValue(s.challenge);
  }, []);

  const cancelEdit = useCallback(() => {
    setEditingId(null);
    setEditValue("");
  }, []);

  const saveEdit = useCallback(
    async (s: SquadSessionSummary) => {
      const value = editValue.trim();
      setEditingId(null);
      if (!value || value === s.challenge) return;
      // Otimista: atualiza a lista já; reverte com um reload se o motor recusar.
      setSessions((prev) => prev?.map((x) => (x.id === s.id ? { ...x, challenge: value } : x)) ?? prev);
      try {
        await renameSquadSession(s.id, value, accessToken, currentTenantId);
      } catch {
        toast.error("Não consegui renomear a sessão.");
        await load();
      }
    },
    [editValue, load, accessToken, currentTenantId],
  );

  /* Baixa o logs.md da sessão. Mora aqui, e não no card, porque é aqui que o
     `accessToken` existe — e o card, por contrato, não tem dados próprios. */
  const downloadLog = useCallback(
    async (sessionId: string) => {
      const md = await getSessionLog(sessionId, accessToken);
      baixarTexto(`logs-${sessionId}.md`, md, "text/markdown");
    },
    [accessToken],
  );

  /* Sessões com a exportação do relatório de LLM em voo. Ref, e não estado: a trava
     precisa valer já no segundo clique, antes de qualquer re-render. */
  const exportingRef = useRef(new Set<string>());

  /* Baixa o relatório de uso da LLM da sessão (só `mjv-admin` chega aqui). O 404 traz o
     motivo no `detail` (ex.: sessão sem chamadas registradas) e vai direto para o toast. */
  const exportLlmReport = useCallback(
    async (sessionId: string) => {
      if (exportingRef.current.has(sessionId)) return;
      exportingRef.current.add(sessionId);
      try {
        const { filename, markdown } = await getSessionLlmReport(
          sessionId,
          accessToken,
          currentTenantId,
        );
        baixarTexto(filename, markdown, "text/markdown");
      } catch (e) {
        toast.error(problemDetail(e, 404) ?? LLM_REPORT_FAIL);
      } finally {
        exportingRef.current.delete(sessionId);
      }
    },
    [accessToken, currentTenantId],
  );

  /* Encerra a sessão (pausada ou no gate) ou a tira da fila. Destrutivo e final: só chega
     aqui depois do diálogo de confirmação (`EncerrarSessaoDialog`).

     ⚠ O POST só PEDE. Ele volta 200 na hora, com a sessão ainda `running` no banco —
     quem grava `interrupted` é o worker, quando o runner alcança o próximo checkpoint.
     Por isso aqui não há toast de sucesso nem releitura: os dois ficam no efeito de
     observação abaixo, que é quem sabe quando o motor de fato parou. Anunciar a
     interrupção no retorno do POST é afirmar um estado que ainda não existe. */
  const cancelSession = useCallback(
    async (s: SquadSessionSummary) => {
      setCancellingId(s.id); // liga o efeito de observação e trava o item do menu
      try {
        await cancelSquadSession(s.id, accessToken, currentTenantId);
      } catch {
        setCancellingId(null);
        toast.error(ENCERRAR[encerrarDaSessao(s.status) ?? "sessao"].falha);
      }
    },
    [accessToken, currentTenantId],
  );

  /* Observa a sessão até o motor parar de fato. Efeito, e não um laço dentro do
     callback, porque assim o cleanup do React garante o fim do polling quando a aba
     é desmontada — um laço solto seguiria chamando `setSessions` num componente que
     já saiu da tela.

     A cada tique relemos a LISTA (a mesma rota da tela) em vez do detalhe da sessão:
     é o que mantém o resto dos cards vivo de graça, e o custo é o mesmo de um clique
     em "Atualizar". */
  useEffect(() => {
    const sid = cancellingId;
    if (!sid) return;

    let vivo = true;
    let tentativas = 0;
    const teto = Math.ceil(CANCEL_POLL_TETO_MS / CANCEL_POLL_MS);

    const timer = setInterval(() => {
      void (async () => {
        tentativas += 1;
        let atuais: SquadSessionSummary[];
        try {
          atuais = await listSquadSessions(accessToken, currentTenantId);
        } catch {
          // Falha de rede no meio da espera não desfaz o pedido, que já foi aceito:
          // erramos este tique e tentamos no próximo, até o teto.
          if (vivo && tentativas >= teto) setCancellingId(null);
          return;
        }
        if (!vivo) return;
        setSessions(atuais);

        const alvo = atuais.find((x) => x.id === sid);
        // Sumiu da lista (excluída em outra aba) conta como parada: o que não pode é
        // seguir observando uma sessão que não existe mais.
        // `queued`, `paused` e `awaiting` também seguem vivas: o cancelamento só vale
        // quando ela sai da lista de ativas (FILA-16, PAU-14).
        if (
          !alvo ||
          (alvo.status !== "running" &&
            alvo.status !== "queued" &&
            alvo.status !== "paused" &&
            alvo.status !== "awaiting")
        ) {
          setCancellingId(null);
          toast.success("Sessão encerrada");
          return;
        }
        if (tentativas >= teto) {
          setCancellingId(null);
          toast.info(
            "A sessão ainda está parando. Ela se encerra no próximo passo do squad.",
          );
        }
      })();
    }, CANCEL_POLL_MS);

    return () => {
      vivo = false;
      clearInterval(timer);
    };
  }, [cancellingId, accessToken, currentTenantId]);

  const removeSession = useCallback(
    async (s: SquadSessionSummary) => {
      if (!window.confirm("Excluir esta sessão? Esta ação não pode ser desfeita.")) return;
      const snapshot = sessions;
      setSessions((prev) => prev?.filter((x) => x.id !== s.id) ?? prev);
      try {
        await deleteSquadSession(s.id, accessToken, currentTenantId);
        toast.success("Sessão excluída.");
      } catch {
        setSessions(snapshot ?? null); // reverte se o motor falhar
        toast.error("Não consegui excluir a sessão.");
      }
    },
    [sessions, accessToken],
  );

  const rerun = useCallback(
    async (s: SquadSessionSummary) => {
      // RETOMA a sessão em vez de recriá-la: MESMO id, e o motor roda só as fases que
      // faltam. Antes daqui saía um `createSquadSession`, que refazia tudo do zero —
      // jogando fora exatamente o trabalho que a interrupção preservou e abrindo um
      // segundo card para o mesmo desafio.
      //
      // O time NÃO é enviado: o motor o resolve do `squad_slug` gravado na própria
      // sessão. Repetir daqui um dado que o servidor já tem foi o que produziu o
      // `404 time 'Comitê de Oportunidades' não encontrado`.
      try {
        await rerunSquadSession(s.id, accessToken, currentTenantId);
        // Volta a rodar → abre a sessão EXISTENTE na aba Arquivos, onde as fases
        // aparecem. As já concluídas vêm marcadas no plano que o motor publica.
        navigate(sessionTabPath(s.id, "files"));
      } catch (e) {
        toast.error(`Não consegui rodar de novo (${String(e)}).`);
      }
    },
    [navigate, accessToken, currentTenantId],
  );

  /* Squads presentes no histórico (nome normalizado) — opções do filtro. */
  const squadOptions = useMemo(() => {
    const names = new Set<string>();
    for (const s of sessions ?? []) {
      const name = displaySquadName(s.squad);
      if (name) names.add(name);
    }
    return [...names].sort((a, b) => a.localeCompare(b, "pt-BR"));
  }, [sessions]);

  /* Sessões após busca (desafio + receita) + período + squad. */
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const minDate =
      period === "all" ? null : new Date(Date.now() - Number(period) * 24 * 60 * 60 * 1000);
    return (sessions ?? []).filter((s) => {
      if (q && !`${s.challenge} ${prettyRecipe(s.recipe)}`.toLowerCase().includes(q)) return false;
      if (squadFilter !== "all" && displaySquadName(s.squad) !== squadFilter) return false;
      if (minDate) {
        const created = new Date(s.created);
        if (!Number.isNaN(created.getTime()) && created < minDate) return false;
      }
      return true;
    });
  }, [sessions, search, period, squadFilter]);

  const hasSessions = !!sessions && sessions.length > 0;

  /* A fila do cliente sai da lista INTEIRA, e não da filtrada: a busca esconde cards, mas
     quem tem a vez e quantas esperam não muda com o filtro. */
  const fila = useMemo(() => lerFila(sessions), [sessions]);
  const faixa = deferred || error ? null : faixaDaBiblioteca(fila);

  /* Corpo da aba. Cadeia de guardas em vez de ternários encadeados: a ordem é
     a mesma de antes (carregando → erro → sem sessão nenhuma → filtro sem
     resultado → grade) e cada ramo continua devolvendo o mesmo nó. */
  const renderBody = () => {
    /* Antes de tudo — inclusive do spinner: com `deferred` a carga nem sai, então o
       ramo de "carregando" só piscaria na primeira renderização. E o vazio aqui não
       é "nenhuma sessão ainda": esse texto afirma que o balde do cliente está vazio,
       quando o que falta é escolher de qual cliente ler. */
    if (deferred) {
      return <SelectCustomerState areaName="sessões" />;
    }

    if (loading && sessions === null) {
      return (
        <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin text-primary" />
          Carregando sessões…
        </div>
      );
    }

    if (error) {
      return (
        <Card className="flex flex-col items-center gap-3 rounded-2xl border-border/50 p-10 text-center">
          <WifiOff className="size-5 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">Motor de squad offline</p>
          <p className="max-w-sm text-xs text-muted-foreground">
            Não consegui falar com o squad-engine em localhost:5810. Suba o motor
            (uvicorn) e tente de novo.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              load().catch((e) => setError(String(e)));
            }}
          >
            <RefreshCw className="size-3.5" />
            Tentar novamente
          </Button>
        </Card>
      );
    }

    if (sessions?.length === 0) {
      return (
        <Card className="flex flex-col items-center gap-3 rounded-2xl border-border/50 p-10 text-center">
          <div className="rounded-full bg-muted p-3">
            <MessageSquareDashed className="size-6 text-muted-foreground" />
          </div>
          <p className="text-sm font-medium text-foreground">Nenhuma sessão ainda</p>
          <p className="max-w-xs text-xs text-muted-foreground">
            Mande um desafio no {GLOSSARY.AI_SQUADS}. As sessões que o squad
            rodar aparecem aqui.
          </p>
        </Card>
      );
    }

    if (visible.length === 0) {
      return (
        <p className="py-12 text-center text-sm text-muted-foreground">
          Nenhuma sessão encontrada. Ajuste os filtros e tente novamente.
        </p>
      );
    }

    return (
      <div className="grid auto-rows-fr grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-3">
        {visible.map((s) => (
          <SquadSessionCard
            key={s.id}
            session={s}
            isEditing={editingId === s.id}
            editValue={editValue}
            canRerun={s.status === "error"}
            isCancelling={cancellingId === s.id}
            fila={fila}
            lockedBy={travaDeOutraPessoa(s, user?.id)}
            onOpen={() => navigate(sessionTabPath(s.id, initialSessionTab(s.status)))}
            onStartEdit={() => startEdit(s)}
            onRerun={() => {
              rerun(s).catch(failToast("Não consegui rodar de novo."));
            }}
            onRemove={() => {
              removeSession(s).catch(failToast("Não consegui excluir a sessão."));
            }}
            onCancel={() => setConfirmando(s)}
            onEditChange={setEditValue}
            onSaveEdit={() => {
              saveEdit(s).catch(failToast("Não consegui renomear a sessão."));
            }}
            onCancelEdit={cancelEdit}
            /* `undefined` com a env desligada — é assim que o item some do menu. */
            onDownloadLog={
              AUDIT_EXPORT
                ? () => {
                    downloadLog(s.id).catch(
                      failToast("Não foi possível baixar o log desta sessão."),
                    );
                  }
                : undefined
            }
            /* Só `mjv-admin`: `undefined` para os outros papéis tira o item do menu. */
            onExportLlmReport={
              isMjvAdmin
                ? () => {
                    exportLlmReport(s.id).catch(failToast(LLM_REPORT_FAIL));
                  }
                : undefined
            }
          />
        ))}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-1 pb-1">
        {hasSessions && (
          <>
            <div className="relative">
              <Search className="absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar sessão"
                className="h-7 w-[200px] pl-7 text-xs"
              />
            </div>

            <Select value={period} onValueChange={(v) => setPeriod(v as Period)}>
              <SelectTrigger size="sm" className={`ml-auto ${GHOST_TRIGGER}`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIOD_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={squadFilter} onValueChange={setSquadFilter}>
              <SelectTrigger size="sm" className={GHOST_TRIGGER}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os squads</SelectItem>
                {squadOptions.map((name) => (
                  <SelectItem key={name} value={name}>
                    {name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </>
        )}

        <RefreshButton
          className={hasSessions ? "" : "ml-auto"}
          loading={loading}
          autoEnabled={autoRefreshEnabled}
          onAuto={refreshSilently}
          onManual={() => {
            load().catch((e) => setError(String(e)));
          }}
        />
      </div>

      {/* Quem tem a vez e quantas esperam, antes dos cards: várias sessões vivas é o normal. */}
      {faixa && <AvisoDaFila texto={faixa} className="rounded-lg" />}

      {renderBody()}

      <EncerrarSessaoDialog
        gesto={confirmando ? encerrarDaSessao(confirmando.status) : null}
        onClose={() => setConfirmando(null)}
        onConfirm={() => {
          const alvo = confirmando;
          setConfirmando(null);
          if (!alvo) return;
          cancelSession(alvo).catch(failToast(ENCERRAR[encerrarDaSessao(alvo.status) ?? "sessao"].falha));
        }}
      />
    </div>
  );
}
