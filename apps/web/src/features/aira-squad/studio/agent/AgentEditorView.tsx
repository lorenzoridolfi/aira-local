import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { ArrowLeft } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Chip } from "@aira/ui/components/chip";
import { IconButton } from "@aira/ui/components/icon-button";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { NativeSelect } from "@aira/ui/components/native-select";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { OpenSidebarButton } from "@/components/shared/OpenSidebarButton";
import { generateId } from "@/lib/id";
import { slugify } from "@/lib/slugify";
import { CanvasChatToggle, CanvasHeaderFrame, CanvasShell } from "../../components/CanvasShell";
import { HubChatPanel } from "../../components/HubChatPanel";
import type { HubChatItem } from "../../types";
import { useStudioStore } from "../lib/studio-store";
import { useStudioAgents } from "../lib/use-studio-agents";
import { useStudioMethods } from "../lib/use-studio-methods";
import { useStudioDossiers } from "../lib/use-studio-dossiers";
import { comDossies, corpoDoAgente, vinculosComAProsa } from "../lib/agent-ficha-v3";
import type { AgentCorpoV3, AgentFichaV3, DossieDoAgenteV3 } from "../lib/agents-api";
import { ARCHETYPES, type StudioAgent } from "../lib/studio-types";
import { StudioNotFound } from "../StudioNotFound";
import { studioPath } from "../studio-routes";
import { LensProseEditor, type LensReference, type LensReferenceOption } from "./LensProseEditor";
import { DossierLinksField } from "./DossierLinksField";
import { TensionsField } from "./TensionsField";

/**
 * AgentEditorView — criar/editar um agente (tela 5): identidade e lente,
 * repertório, tensões e uso. A lente é prosa com slash (a prosa É o formulário
 * — Trava 3); os vínculos estruturados que saem dos tokens aparecem no
 * repertório como leitura. O servidor NÃO serializa a prosa em tabela: o
 * método citado pelo `/` vira vínculo porque o Salvar o manda em `methods`.
 * Dossiês citados pelo `/` ainda não viajam (TD-5).
 *
 * Mesma casca do compor e da sessão (`CanvasShell`): as duas rotas de edição
 * do Estúdio não podem ter cada uma o seu header. Aqui não há aba: o agente
 * não tem um documento que o front possa mostrar sem inventá-lo — quem
 * serializa a prosa em tabela é o servidor (Trava 3).
 *
 * "Squads que usam · N" era o ID card (pin 19), derivado do elenco dos manifestos da
 * FIXTURE. Saiu na T18: o vínculo reverso só existe no banco, e a v3 não tem rota que o
 * leia — o `GET /squad/v1/squads` devolve `members_count`, não o elenco. Volta com
 * `GET /squad/v1/agents/{slug}/usos`. "N contribuições" continua FORA: precisa do trace.
 *
 * `/canvas/library/agents/new/edit` cai aqui com slug "new" = criação.
 *
 * ── Desde a T17 esta tela fala com o BANCO ────────────────────────────────
 * O agente vem de `GET /squad/v1/agents/{slug}` (a FICHA, com persona, tensões e
 * repertório) e o Salvar vai para `POST`/`PUT` pelo `useStudioAgents`. O reducer saiu do
 * caminho da escrita: ele continua sendo o modelo da TELA, semeado por `agents/loaded`.
 *
 * A ficha crua fica ao lado do rascunho (`cru`) porque o `PUT` da v3 é substituição
 * TOTAL: campos que esta tela não modela (`uses_*`, `default_knowledge`) viajam de volta
 * intactos a partir dela — é a F-2. Editar sem o cru em mãos apagaria o que a tela nem
 * sabe que existe.
 *
 * Os vínculos de dossiê se editam aqui desde 23/10 (`DossierLinksField`), sobre a lista
 * crua (`dossies`), e os dossiês citados na lente entram neles ao salvar: a v4 não tira
 * vínculo da prosa. Os MÉTODOS citados na lente ainda não entram (fica com a rodada dos
 * métodos); o repertório diz isso.
 */

/** A volta: a aba Agentes do Studio. `/canvas/library/agents` não é rota (23/10). */
const AGENTES = studioPath(null, "agents");

/** Sanitiza SEM comer o hífen sendo digitado: `slugify` a cada tecla apagaria
    o "-" no fim do valor parcial e "lente-nova" viraria "lentenova". O slug
    final passa pelo `slugify` no salvar. */
function sanitizeSlugDraft(valor: string): string {
  return valor
    .toLowerCase()
    .replace(/\s+/g, "-")
    .replace(/[^a-z0-9-]+/g, "")
    .replace(/-{2,}/g, "-");
}

function agenteVazio(): StudioAgent {
  return {
    slug: "",
    name: "",
    archetype: "expert",
    description: "",
    model: null,
    persona: "",
    origin: "panel",
    tensions: [],
    methodBindings: [],
    dossierBindings: [],
  };
}

/** Fala do painel na coluna de chat — mesmo formato da timeline da sessão. */
function fala(texto: string): HubChatItem {
  return {
    kind: "message",
    message: {
      id: generateId(),
      role: "assistant",
      content: texto,
      sources_used: [],
      created_at: new Date().toISOString(),
    },
  };
}

export function AgentEditorView() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { state } = useStudioStore();

  const criando = slug === "new";

  const acervo = useStudioAgents();
  const { carregarFicha } = acervo;
  /* O catálogo do `/` da prosa. Os métodos vêm da v3 (ASM-12), como no compor; os dossiês
     entram pelo `useStudioDossiers`, que despacha `dossiers/loaded`.

     ⚠ Este hook de dossiês é a correção da ressalva da T17: até aqui esta rota não o
     chamava, `state.dossiers` ficava VAZIO e o menu do `/` oferecia só métodos — um
     editor que promete citar dossiês e não lista nenhum. */
  const catalogoDeMetodos = useStudioMethods();
  useStudioDossiers();

  const [draft, setDraft] = useState<StudioAgent | null>(() =>
    criando ? agenteVazio() : null,
  );
  /** A ficha do servidor, byte a byte — o que o `PUT` devolve intacto (F-2). */
  const [cru, setCru] = useState<AgentFichaV3 | null>(null);
  const [carregando, setCarregando] = useState(!criando);
  /** A ficha não veio. O motivo já saiu por toast, no `carregarFicha`. */
  const [falhou, setFalhou] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [chatCollapsed, setChatCollapsed] = useState(false);
  // Referências vivas dos tokens da prosa (v1: leitura no repertório).
  const [lensRefs, setLensRefs] = useState<LensReference[]>([]);
  /** Os vínculos de dossiê, na forma crua da API (ver `DossierLinksField`). */
  const [dossies, setDossies] = useState<DossieDoAgenteV3[]>([]);
  /* Métodos tirados do repertório pelo X do chip. O token "🔧 slug" pode seguir na prosa,
     e sem esta lista o Salvar o leria como vínculo novo e desfaria a remoção. */
  const [removidos, setRemovidos] = useState<ReadonlySet<string>>(() => new Set());

  // Navegar para OUTRO agente não remonta o componente (mesma rota, outro
  // param) — reset síncrono por slug, mesma disciplina do useStudioDraft.
  // Síncrono porque a ficha nova chega DEPOIS: sem isto, o agente anterior
  // ficaria na tela durante a busca, editável, sob o nome do novo.
  const alvoRef = useRef<string | undefined>(slug);
  if (alvoRef.current !== slug) {
    alvoRef.current = slug;
    setDraft(criando ? agenteVazio() : null);
    setCru(null);
    setCarregando(!criando);
    setFalhou(false);
    setDirty(false);
    setLensRefs([]);
    setDossies([]);
    setRemovidos(new Set());
  }

  /* A ficha COMPLETA, sob demanda: o resumo de `GET /squad/v1/agents` não traz persona,
     tensões nem repertório, e é exatamente isso que esta tela edita. */
  useEffect(() => {
    if (criando || !slug) return;
    let vivo = true;
    carregarFicha(slug).then((ficha) => {
      if (!vivo) return;
      setCarregando(false);
      if (!ficha) {
        setFalhou(true);
        return;
      }
      setDraft(ficha);
      setCru(ficha._cru);
      setDossies(ficha._cru.dossiers ?? []);
      setDirty(false);
    });
    return () => {
      vivo = false;
    };
  }, [slug, criando, carregarFicha]);

  const options = useMemo<LensReferenceOption[]>(
    () => [
      ...catalogoDeMetodos.methods.map((m) => ({
        id: `method:${m.slug}`,
        kind: "method" as const,
        slug: m.slug,
        label: m.name,
      })),
      ...state.dossiers.map((d) => ({
        id: `dossier:${d.slug}`,
        kind: "dossier" as const,
        slug: d.slug,
        label: d.name,
      })),
    ],
    [catalogoDeMetodos.methods, state.dossiers],
  );

  /* "Não está na biblioteca" é afirmação sobre o ACERVO, e quem a sustenta é a lista da
     rota — não a falha de uma leitura. Só depois de `agentesCarregados` dá para dizer
     que o slug não existe; antes disso o que há é espera. */
  const foraDoAcervo =
    !criando && state.agentesCarregados && !state.agents.some((a) => a.slug === slug);
  if (foraDoAcervo) return <StudioNotFound kind="agent" />;
  if (falhou) {
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="grid justify-items-center gap-3 text-center">
          <p className="text-sm text-muted-foreground">
            Não foi possível abrir este agente.
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to={AGENTES}>Voltar para agentes</Link>
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setFalhou(false);
                setCarregando(true);
                if (slug) {
                  carregarFicha(slug).then((ficha) => {
                    setCarregando(false);
                    if (!ficha) return setFalhou(true);
                    setDraft(ficha);
                    setCru(ficha._cru);
                    setDossies(ficha._cru.dossiers ?? []);
                  });
                }
              }}
            >
              Tentar de novo
            </Button>
          </div>
        </div>
      </div>
    );
  }
  if (carregando || !draft) {
    return (
      <p className="grid h-full place-items-center p-6 text-sm text-muted-foreground">
        Carregando agente…
      </p>
    );
  }

  const editar = (parcial: Partial<StudioAgent>) => {
    setDraft((a) => (a ? { ...a, ...parcial } : a));
    setDirty(true);
  };

  const slugFinal = slugify(draft.slug);
  /* Só o acervo ATIVO: o arquivado não vem em `GET /squad/v1/agents`, e o slug dele segue
     reservado. Essa colisão quem nomeia é o 409 do servidor, traduzido em `erroDoAgente`
     — o aviso daqui é conveniência, não a guarda. */
  const slugEmUso = criando && state.agents.some((a) => a.slug === slugFinal);
  const podeSalvar =
    dirty &&
    !acervo.salvando &&
    draft.name.trim() !== "" &&
    (!criando || (slugFinal !== "" && !slugEmUso));

  /**
   * Salvar = ir à rota. `POST` quando é criação, `PUT` no resto.
   *
   * Os dois esperam a resposta: `useMutation` devolve `undefined` quando o servidor
   * recusou (e já deu o toast com o motivo), e é isso que mantém o rascunho na tela, com
   * o `dirty` de pé, em vez de fingir que gravou.
   */
  const dossiesDaProsa = lensRefs.filter((r) => r.kind === "dossier").map((r) => r.slug);

  const salvar = async () => {
    if (!podeSalvar) return;
    const dossiers = comDossies(dossies, dossiesDaProsa);

    /* O servidor não lê a prosa: o método citado pelo `/` só vira vínculo se viajar em
       `methods`. O removido pelo X fica de fora mesmo com o token ainda na prosa. Sem
       mudança contra o cru, os vínculos ficam como ele os tem. */
    const metodos = vinculosComAProsa(
      draft.methodBindings,
      lensRefs
        .filter((r) => r.kind === "method" && !removidos.has(r.slug))
        .map((r) => r.slug),
    );
    const doCru = (cru?.methods ?? []).map((m) => m.method_slug);
    const metodosMudaram =
      metodos.length !== doCru.length || metodos.some((b, i) => b.methodSlug !== doCru[i]);

    if (criando) {
      const resposta = await acervo.criarAgente({
        slug: slugFinal,
        name: draft.name.trim(),
        archetype: draft.archetype as AgentCorpoV3["archetype"],
        description: draft.description,
        persona: draft.persona,
        tensions: draft.tensions,
        ...(dossiers.length ? { dossiers } : {}),
        ...(metodos.length > 0 && {
          uses_methods: true,
          methods: metodos.map((b) => ({
            method_slug: b.methodSlug,
            purpose: b.purpose,
            modes: b.modes,
            ordinal: b.ordinal,
          })),
        }),
      });
      if (!resposta) return;
      setDirty(false);
      navigate(`/canvas/library/agents/${slugFinal}/edit`, { replace: true });
      return;
    }

    if (!cru) return;
    const resposta = await acervo.salvarAgente(
      draft.slug,
      /* A lente, as tensões, os métodos e os vínculos de dossiê entram por aqui; `uses_*` e
         `default_knowledge` viajam do cru, intactos (F-2). */
      corpoDoAgente(
        cru,
        {
          name: draft.name,
          archetype: draft.archetype,
          description: draft.description,
          persona: draft.persona,
          tensions: draft.tensions,
          ...(metodosMudaram && { methodBindings: metodos }),
        },
        { dossiers },
      ),
    );
    if (!resposta) return;
    setDirty(false);
    setDossies(dossiers);
    if (metodosMudaram) setDraft((a) => (a ? { ...a, methodBindings: metodos } : a));
    /* O servidor versionou: o cru na mão é de uma versão atrás. Só ele é relido — o
       rascunho fica onde está, porque quem edita é a pessoa, não a resposta. */
    const nova = await carregarFicha(draft.slug);
    if (nova) setCru(nova._cru);
  };

  const nomeMetodo = new Map(catalogoDeMetodos.methods.map((m) => [m.slug, m.name]));
  /* O token cujo método já está vinculado não é novidade: o chip do vínculo já o mostra.
     Sem o filtro, depois do Salvar o mesmo método apareceria duas vezes. Os dossiês da
     prosa aparecem no `DossierLinksField`. */
  const metodosVinculados = new Set(draft.methodBindings.map((b) => b.methodSlug));
  const metodosDaProsa = [
    ...new Set(
      lensRefs
        .filter(
          (r) =>
            r.kind === "method" && !metodosVinculados.has(r.slug) && !removidos.has(r.slug),
        )
        .map((r) => r.slug),
    ),
  ];
  /** Tira o método do repertório. Vale no Salvar, como o resto do rascunho. */
  const removerMetodo = (slug: string) => {
    editar({ methodBindings: draft.methodBindings.filter((b) => b.methodSlug !== slug) });
    setRemovidos((atuais) => new Set(atuais).add(slug));
  };

  const abertura = fala(
    criando
      ? "Um agente novo é uma lente: escreva em prosa o que ele vê e, com /, cite os métodos e dossiês que ele abre. Os dossiês citados entram no repertório ao salvar."
      : `Você está editando ${draft.name}. A lente é prosa — digite / para inserir um método ou um dossiê no meio do texto.`,
  );

  return (
    <CanvasShell
      chatCollapsed={chatCollapsed}
      header={
        <CanvasHeaderFrame
          chatCollapsed={chatCollapsed}
          left={
            <>
              <OpenSidebarButton />
              {/* A volta — mesma razão do compor: a tela não tem item de sidebar. */}
              <IconButton
                asChild
                variant="ghost"
                size="xs"
                label="Voltar para agentes"
                className="shrink-0"
              >
                <Link to={AGENTES}>
                  <ArrowLeft />
                </Link>
              </IconButton>
              <h1 className="min-w-0 truncate text-xs font-medium text-foreground">
                {criando ? "Criar agente" : draft.name}
              </h1>

              <div className="ml-auto mr-3 flex shrink-0 items-center gap-0.5">
                <CanvasChatToggle
                  collapsed={chatCollapsed}
                  onToggle={() => setChatCollapsed((v) => !v)}
                />
              </div>
            </>
          }
          right={
            <>
              <div className="ml-auto flex shrink-0 items-center gap-1">
                <Button size="sm" onClick={salvar} disabled={!podeSalvar}>
                  {criando ? "Criar agente" : "Salvar"}
                </Button>
              </div>
            </>
          }
        />
      }
      chat={
        <HubChatPanel
          items={[abertura]}
          streaming={false}
          onSend={() => {}}
          composerDisabled
          toolbarSlot={null}
          placeholder="Peça uma mudança na lente · em breve"
        />
      }
    >
      <ScrollArea className="h-full min-h-0">
        <div className="mx-auto grid max-w-3xl gap-6 p-6">
          {/* ── Identidade ── */}
          <section className="grid gap-4">
            <h2 className="text-sm font-semibold">Identidade</h2>
            <div className="grid grid-cols-2 gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="agent-name">Nome</Label>
                <Input
                  id="agent-name"
                  value={draft.name}
                  onChange={(e) => {
                    editar({ name: e.target.value });
                    if (criando) editar({ slug: slugify(e.target.value) });
                  }}
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="agent-archetype">Arquétipo</Label>
                <NativeSelect
                  id="agent-archetype"
                  value={draft.archetype}
                  onChange={(e) => editar({ archetype: e.target.value })}
                  className="h-9 text-sm"
                >
                  {ARCHETYPES.map((a) => (
                    <option key={a.value} value={a.value}>
                      {a.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>
            {criando && (
              <div className="grid gap-1.5">
                <Label htmlFor="agent-slug">Slug</Label>
                <Input
                  id="agent-slug"
                  value={draft.slug}
                  onChange={(e) => editar({ slug: sanitizeSlugDraft(e.target.value) })}
                />
                {slugEmUso && (
                  <p className="text-[11px] text-warning">
                    Já existe agente com este slug · escolha outro.
                  </p>
                )}
              </div>
            )}
            <div className="grid gap-1.5">
              <Label htmlFor="agent-description">Uma linha sobre o que ele vê</Label>
              <Input
                id="agent-description"
                value={draft.description}
                placeholder="Lente de tamanho e captura de oportunidade — estima mercado e monetização."
                onChange={(e) => editar({ description: e.target.value })}
              />
            </div>
            <div className="grid gap-1.5">
              <Label>Modelo</Label>
              <p className="text-sm text-muted-foreground">
                {draft.model ?? "Definido pelo operador"}
              </p>
            </div>
          </section>

          {/* ── A lente ── */}
          <section className="grid gap-2">
            <h2 className="text-sm font-semibold">A lente</h2>
            <p className="text-[11px] text-muted-foreground">
              Escreva em prosa · digite / para inserir um método ou um dossiê no meio do texto.
            </p>
            <LensProseEditor
              initialText={draft.persona}
              options={options}
              onChange={(personaText, refs) => {
                editar({ persona: personaText });
                setLensRefs(refs);
              }}
            />
          </section>

          {/* ── Repertório (leitura) ── */}
          <section className="grid gap-2">
            <h2 className="text-sm font-semibold">Repertório</h2>
            <div className="flex flex-wrap gap-1.5">
              {/* Dedupe por slug: o corpus grava um binding de dossiê POR GRUPO
                  de slices (o mesmo dossiê aparece N vezes com files distintos);
                  no repertório o que importa é "abre este dossiê". */}
              {[...new Set(draft.methodBindings.map((b) => b.methodSlug))].map((slug) => (
                <Chip
                  key={`m-${slug}`}
                  variant="muted"
                  size="xs"
                  action="remove"
                  actionLabel={`Remover ${nomeMetodo.get(slug) ?? slug} do repertório`}
                  onAction={() => removerMetodo(slug)}
                >
                  🔧 {nomeMetodo.get(slug) ?? slug}
                </Chip>
              ))}
              {metodosDaProsa.map((slug) => (
                <Chip key={`novo-${slug}`} variant="outline" size="xs">
                  🔧 {nomeMetodo.get(slug) ?? slug} · da prosa
                </Chip>
              ))}
              {draft.methodBindings.length + metodosDaProsa.length === 0 && (
                <span className="text-xs text-muted-foreground">
                  Nenhum método vinculado · insira pelo / na prosa.
                </span>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground">
              Os métodos citados na prosa viram vínculo ao salvar, e o X tira o método do
              repertório.
            </p>
            <h3 className="text-xs font-medium text-muted-foreground">Dossiês</h3>
            <DossierLinksField
              value={dossies}
              dossiers={state.dossiers}
              daProsa={dossiesDaProsa}
              onChange={(lista) => {
                setDossies(lista);
                setDirty(true);
              }}
            />
          </section>

          {/* ── Tensões ── */}
          <section className="grid gap-2">
            <h2 className="text-sm font-semibold">Tensões</h2>
            <TensionsField
              value={draft.tensions}
              agents={state.agents}
              selfSlug={draft.slug}
              onChange={(tensions) => editar({ tensions })}
            />
          </section>

        </div>
      </ScrollArea>
    </CanvasShell>
  );
}
