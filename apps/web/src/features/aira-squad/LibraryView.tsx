/**
 * LibraryView — biblioteca do Squads (/canvas/library).
 *
 * Equivalente à biblioteca de skills: catálogo gerenciável de times,
 * experts e habilidades. Layout no padrão do /settings: PageSidebarLayout +
 * aside de seções + conteúdo.
 *
 * A seção ativa sai do segmento de rota (/canvas/library/{squads,profiles,
 * sessions}); a rota-base é a home (LibraryOverview). O catálogo é REAL — vem do
 * SquadCatalogProvider —, mas o CRUD/edição segue em memória: o backend é
 * read-only nesta onda.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router";
import { toast } from "sonner";
import { Loader2, Plus, Search, Upload } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Input } from "@aira/ui/components/input";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "@aira/ui/components/tabs";
import { PageHeader } from "@aira/ui/patterns/page-header";
import { slugify } from "@/lib/slugify";
import { useConfirm } from "@/hooks/use-confirm";
import { PageSidebarLayout } from "@/layouts/PageSidebarLayout";
import { MOCK_PERSONA_GROUPS } from "@/mocks"; // @mock — personas (fora de escopo do catálogo)
import { useSquadCatalog } from "./lib/use-squad-catalog";
import { withSeedPresentation } from "./lib/corpus-agents";
import { useLibraryProfiles } from "./lib/use-library-profiles";
import { useCatalogLibrarySquads } from "./lib/catalog-library-squads";
import { SquadsExplorer } from "./components/SquadsExplorer";
import { ExpertsExplorer } from "./components/ExpertsExplorer";
import { KnowledgeExplorer } from "@/features/knowledge/KnowledgeExplorer";
import { useIsDemoFebraban } from "@/providers/demo-profile";
import { useCanCurateLibrary } from "@/providers/app-role";
import {
  LIBRARY_HOME,
  LIBRARY_TABS,
  libraryTabFromPathname,
  type LibraryTab,
} from "./library/library-nav";
import { LibraryAside } from "./library/LibraryAside";
import { useSectionEntry } from "./library/use-section-entry";
import { LibraryOverview } from "./library/LibraryOverview";
import { LibrarySessions } from "./library/LibrarySessions";
import { ExpertFormDialog, type ExpertFormValues } from "./library/ExpertFormDialog";
import { SquadFormDialog, type SquadFormValues } from "./library/SquadFormDialog";
import type {
  Expert,
  ExpertSquad,
  ExpertTone,
  ExplorerSelection,
  ProfileKind,
  ProfilesTab,
} from "./types";

const TONES: ExpertTone[] = ["blue", "violet", "teal", "amber", "indigo", "rose"];

/** Hash estável de string — semente determinística para o avatar de fallback. */
function hashString(text: string): number {
  let h = 0;
  // Itera por PONTO DE CÓDIGO (`for...of`), não por unidade UTF-16: um emoji
  // entra uma vez, e não como as duas metades de um par substituto. Para todo
  // texto do BMP — acentos, cedilha e CJK inclusive — o hash é idêntico ao da
  // versão indexada por `charCodeAt`; só nome fora do BMP muda de valor, e o
  // que dele deriva (sexo/tom do avatar) é gravado no expert no momento da
  // criação e nunca recomputado, então nenhum expert existente é afetado.
  for (const ch of text) {
    // `Math.imul(x, 1)` é ToInt32(x) — o mesmo wraparound de 32 bits com sinal
    // que o antigo `| 0` fazia, e o wraparound aqui é intencional (hash estilo
    // Java), não truncamento de decimal. Por isso NÃO cabe `Math.trunc`: sem o
    // wrap, `h` cresceria além de 2^53 e o hash deixaria de ser estável.
    h = Math.imul(Math.imul(h, 31) + ch.codePointAt(0), 1);
  }
  return Math.abs(h);
}

/** Perfil criado pelo usuário (em memória) — o único que pode ser EXCLUÍDO pelo
    dialog. Perfil vindo do corpus é read-only por contrato (a rota é GET-only, a
    ingestão é por script): "excluir" ali sumiria da tela e voltaria no reload. */
function isCustomProfile(id: string): boolean {
  return id.startsWith("custom-");
}

/** A lista que chegou do servidor + o que só existe nesta tela: `extra` (o squad
    injetado por router state) e os itens `custom-*` criados em memória. Re-semear com
    a resposta crua apagaria esses itens a cada nova leitura. Id que o servidor devolve
    vence o local. */
function withLocalItems<T extends { id: string }>(server: T[], current: T[], extra: T[] = []): T[] {
  const ids = new Set(server.map((item) => item.id));
  const locals = [...extra, ...current.filter((item) => isCustomProfile(item.id))].filter((item) => {
    if (ids.has(item.id)) return false;
    ids.add(item.id);
    return true;
  });
  return [...server, ...locals];
}

/** ID custom legível e único: `custom-<slug>`, com sufixo numérico se colidir
    com um expert/time já existente (evita seleção/edição no registro errado). */
function uniqueCustomId(name: string, existing: { id: string }[]): string {
  const base = `custom-${slugify(name)}`;
  if (!existing.some((item) => item.id === base)) return base;
  let n = 2;
  while (existing.some((item) => item.id === `${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/**
 * Sincroniza a participação de um expert nos times marcados no formulário.
 * Entrada nova habilita todas as habilidades do expert naquele time; saída de um
 * time onde ele era lead promove o primeiro remanescente. Times cuja
 * participação não mudou voltam pela mesma referência (sem re-render à toa).
 *
 * Fora do componente de propósito: aqui a lambda do `.some`/`.filter` fica a dois
 * níveis de aninhamento, e não a cinco (S2004).
 */
function syncExpertSquadMembership(
  squads: ExpertSquad[],
  expertId: string,
  squadIds: string[],
  skillIds: string[],
): ExpertSquad[] {
  return squads.map((squad) => {
    const isMember = squad.members.some((m) => m.expertId === expertId);
    const shouldBeMember = squadIds.includes(squad.id);
    if (isMember === shouldBeMember) return squad;
    const members = shouldBeMember
      ? [...squad.members, { expertId, skillIds }]
      : squad.members.filter((m) => m.expertId !== expertId);
    return {
      ...squad,
      members,
      // Saiu de um time onde era lead: promove o primeiro remanescente.
      leadId:
        !shouldBeMember && squad.leadId === expertId
          ? members[0]?.expertId ?? ""
          : squad.leadId,
    };
  });
}

function sectionLoadingText(
  tab: LibraryTab | null,
  squadsLoading: boolean,
  profilesLoading: boolean,
): string | null {
  if (tab === "squads" && squadsLoading) return "Carregando squads…";
  if (tab === "profiles" && profilesLoading) return "Carregando perfis…";
  if (tab === "knowledge" && (squadsLoading || profilesLoading)) return "Carregando conhecimento…";
  return null;
}

/** Remove o expert de todos os times, promovendo o primeiro remanescente nos
    times em que ele era lead. Mesmo motivo do helper acima para viver aqui. */
function removeExpertFromSquads(squads: ExpertSquad[], expertId: string): ExpertSquad[] {
  return squads.map((squad) => {
    const members = squad.members.filter((m) => m.expertId !== expertId);
    return {
      ...squad,
      members,
      leadId: squad.leadId === expertId ? members[0]?.expertId ?? "" : squad.leadId,
    };
  });
}

export function LibraryView() {
  const navigate = useNavigate();
  const location = useLocation();
  // Sem seção no pathname = home: só os textos de abertura (LibraryOverview).
  const activeTab: LibraryTab | null = libraryTabFromPathname(location.pathname);
  /* As rotas `/canvas/library/*` são o MESMO `LibraryView`: trocar de seção não remonta, e
     sem isto as listas de Squads e Perfis só seriam lidas na primeira entrada. Cada
     entrada na seção muda a chave do `useFetch` dela e a lista é relida (spec
     `library-recarrega-ao-entrar`). Sessões não precisa: ela remonta a cada entrada. */
  const squadsEntry = useSectionEntry(activeTab, "squads");
  const profilesEntry = useSectionEntry(activeTab, "profiles");
  const catalog = useSquadCatalog();
  const library = useLibraryProfiles(profilesEntry);
  /* Fonte da aba Squads: todas as squads de `GET /squad/v1/catalog/squads` (só as
     publicadas), lidas do `SquadCatalogProvider` — spec `api-ai-squad-v4-library-sessions`.
     Antes era o JSON do protótipo (`useJsonLibrarySquads`, mesmo contrato `LibrarySquads`):
     voltar é trocar este import, e nada abaixo muda.
     O nome da variável fica: ela nomeia o PAPEL (os times da vitrine), e renomeá-la
     mexeria em 6 pontos desta tela por nenhum ganho. */
  const corpusSquads = useCatalogLibrarySquads(squadsEntry);
  const activeTabLabel = LIBRARY_TABS.find((t) => t.id === activeTab)?.label ?? "";
  const confirm = useConfirm();

  /* Perfil demo-febraban: único ponto desta tela que pergunta pelo perfil, e
     pergunta pela fonte única (nunca `useCanUseFeature` com a string solta).

     Duas consequências, ambas herdadas da origem:
      - Sessões sai do aside — lá ela é item da sidebar PRIMÁRIA do perfil.
        ⚠️ Só no demo. Na AppSidebarMVP (perfil padrão) o único destino da
        biblioteca é /canvas/library; tirar Sessões do aside para todos
        deixaria a página sem nenhum caminho de navegação.
      - Em Sessões o aside nem monta: um aside de seções com nenhuma ativa só
        confundiria. `collapsible` cai junto — o chevron do PageSidebarLayout é
        renderizado mesmo sem sidebar e ficaria órfão. */
  const isDemoFebraban = useIsDemoFebraban();
  const asideTabs = isDemoFebraban
    ? LIBRARY_TABS.filter((t) => t.id !== "activity")
    : LIBRARY_TABS;
  const hideAside = isDemoFebraban && activeTab === "activity";

  /* Curadoria do acervo (criar squad, criar perfil, enviar arquivo): só o
     mjv-admin. Resolvido UMA vez aqui e distribuído — o explorer de Conhecimento
     recebe por prop, para não conhecer papéis. */
  const canCurate = useCanCurateLibrary();

  /* Seção Conhecimento: a busca e o "Enviar arquivo" moram no header (que é
     desta tela), o input de arquivo mora no explorer — o ref liga os dois. */
  const [knowledgeQuery, setKnowledgeQuery] = useState("");
  const knowledgeUploadRef = useRef<(() => void) | null>(null);

  /* Catálogo em memória — semeado do backend (provider) uma vez após carregar
     (ver effect de seed abaixo). O CRUD/edição segue em memória (backend é
     read-only nesta onda). Vitrine = squads live + preview, ambos do catálogo. */
  const [experts, setExperts] = useState<Expert[]>([]);
  const [squads, setSquads] = useState<ExpertSquad[]>([]);
  /* Perfis da aba Perfis — os agentes do CORPUS (`crew_data`), coleção SEPARADA de
     `experts` (o seed do mock, que segue alimentando Times/Canvas/Triagem). As duas
     não se fundem de propósito: unificar tiraria os membros dos squads "preview",
     cujos experts só existem no seed (spec `library-perfis-do-crew-data`, D-1). */
  const [profiles, setProfiles] = useState<Expert[]>([]);
  /* Squads da aba Squads — SÓ os manifestos do CORPUS (`crew_data/squads`), coleção
     SEPARADA de `squads` (o seed, que segue alimentando Atividades e o dialog de criação).
     A aba lista o que o motor de fato executa: nenhum squad do seed entra, nem os `live`
     (substituídos pelo manifesto de mesmo `engineSlug`) nem os `preview` da vitrine
     comercial, que não têm manifesto nenhum (spec `library-squads-do-corpus`, D-1 revista
     em 2026-07-31 / D-4). */
  const [librarySquads, setLibrarySquads] = useState<ExpertSquad[]>([]);
  const [selection, setSelection] = useState<ExplorerSelection | null>(null);
  /* Aba ativa da biblioteca de Perfis (Experts/Stakeholders/Personas) —
     controlada aqui pra o botão "+ Criar" do header refletir a aba. */
  const [profileTab, setProfileTab] = useState<ProfilesTab>("expert");
  /* Papel do perfil sendo criado — define o `kind` do novo expert. */
  const [createKind, setCreateKind] = useState<ProfileKind>("expert");

  const setTab = (tab: LibraryTab) => {
    const target = LIBRARY_TABS.find((t) => t.id === tab);
    if (target) navigate(target.path);
  };

  const goHome = () => {
    navigate(LIBRARY_HOME);
    setSelection(null);
  };

  // Redirect do esquema legado ?tab= (bookmarks pré-rota) pro segmento
  // correspondente; ?tab desconhecido cai na home.
  useEffect(() => {
    const tab = new URLSearchParams(location.search).get("tab");
    if (!tab) return;
    const target = LIBRARY_TABS.find((t) => t.id === tab);
    navigate(target?.path ?? LIBRARY_HOME, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* O aside de seções contrai sempre que uma seção está aberta (qualquer uma) —
     o conteúdo ganha a largura lateral. O chevron continua reexpandindo
     manualmente; na home (sem seção) o aside fica aberto. */
  const [asideCollapsed, setAsideCollapsed] = useState(activeTab !== null);
  useEffect(() => {
    setAsideCollapsed(activeTab !== null);
    // Reset por seção: Times e Experts entram na visão geral — todos os cards
    // expostos na grade, sem seleção (o detalhe abre ao clicar num card).
    if (activeTab === "squads" || activeTab === "profiles") {
      setSelection(null);
    }
  }, [activeTab]);

  /* ── Dialogs ── */
  const [expertDialogOpen, setExpertDialogOpen] = useState(false);
  const [editingExpert, setEditingExpert] = useState<Expert | null>(null);
  const [squadDialogOpen, setSquadDialogOpen] = useState(false);
  const [editingSquad, setEditingSquad] = useState<ExpertSquad | null>(null);

  // Seed do catálogo real (uma vez, após carregar) + injeção do squad criado por
  // fora (router state). Combinados num único effect para evitar corrida entre o
  // seed assíncrono e a injeção (senão o seed sobrescreveria o injetado).
  const seededRef = useRef(false);
  useEffect(() => {
    if (seededRef.current || catalog.loading) return;
    seededRef.current = true;
    const state = location.state as {
      newSquad?: ExpertSquad;
      newExperts?: Expert[];
    } | null;
    setExperts(state?.newExperts?.length ? [...catalog.experts, ...state.newExperts] : catalog.experts);
    /* `squads` NÃO sai daqui: nas rotas da biblioteca o provider não lê squads (spec
       `library-loading-requisicao-unica`, LLR-05). As duas coleções de squads são
       semeadas pela leitura própria, no efeito de `corpusSquads` abaixo. */
    if (state?.newSquad) {
      navigate(location.pathname + location.search, { replace: true, state: null });
    }
  }, [catalog.loading]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Seed dos perfis do corpus — efeito próprio porque o hook carrega em paralelo ao
     catálogo, com `loading` independente. Re-semeia a cada leitura que chega (toda
     entrada na aba relê a rota), sem perder os perfis criados em memória. */
  useEffect(() => {
    if (library.loading) return;
    setProfiles((prev) => withLocalItems(library.profiles, prev));
  }, [library.loading, library.profiles]);

  /* Seed dos squads da biblioteca — só o corpus. Rota em erro deixa a lista vazia, e a aba
     diz que não carregou (o `emptyState` de erro do `SquadsExplorer`, 22/10) em vez de
     preencher com times que o motor não executa. */
  /* Squad criado por fora (router state) capturado NO PRIMEIRO RENDER, e não dentro do
     effect: o seed do catálogo LIMPA o state (`navigate` com `state: null`), e os dois
     seeds têm gatilhos independentes — quem lesse depois acharia state nulo e o squad
     recém-criado sumiria da aba onde o usuário acabou de cair. */
  const injectedSquadRef = useRef<ExpertSquad | null>(
    (location.state as { newSquad?: ExpertSquad } | null)?.newSquad ?? null,
  );
  /* Re-semeia a cada leitura que chega (toda entrada na aba relê a rota): o servidor vence
     nos ids dele, e o injetado e os criados em memória ficam. */
  useEffect(() => {
    if (corpusSquads.loading) return;
    const injected = injectedSquadRef.current ? [injectedSquadRef.current] : [];
    setLibrarySquads((prev) => withLocalItems(corpusSquads.squads, prev, injected));
    /* A coleção do seed (Atividades, dialogs, "Usado por") lê da MESMA resposta: era a
       leitura do provider, e repeti-la mandava a mesma requisição duas vezes. */
    setSquads((prev) => withLocalItems(corpusSquads.squads, prev, injected));
  }, [corpusSquads.loading, corpusSquads.squads]);

  /* Pool de experts do explorer de Times: a UNIÃO das coleções, não uma delas. Os squads do
     corpus citam agentes do corpus; o lead de cada um é um orquestrador sintético que não
     existe em nenhuma das duas coleções; e um squad criado no dialog (ou injetado pelo
     fluxo de criação) referencia experts do SEED, que é o que aquele form oferece. Passar
     só uma esvaziaria esses cards EM SILÊNCIO — `experts.find` devolve `undefined` e o
     membro some sem erro. Perfil do corpus vence o homônimo do seed (é a fonte de verdade). */
  const squadExpertPool = useMemo(() => {
    const porId = new Map<string, Expert>();
    for (const expert of experts) porId.set(expert.id, expert);
    /* Vence, mas COMPLETADO pelo homônimo do seed: sozinho ele perderia avatar,
       traços e grupo, que o corpus não modela (ver withSeedPresentation). */
    for (const profile of profiles) {
      porId.set(profile.id, withSeedPresentation(profile, porId.get(profile.id)));
    }
    for (const orchestrator of corpusSquads.orchestrators) porId.set(orchestrator.id, orchestrator);
    return [...porId.values()];
  }, [experts, profiles, corpusSquads.orchestrators]);

  /* A aba Perfis lista os agentes do CORPUS, e só eles — o preenchimento não
     acrescenta ninguém, apenas devolve a apresentação de quem tem homônimo no
     seed. Sem isto, o MESMO agente apareceria com ilustração em Times e sem
     ilustração em Perfis. */
  const profilesForDisplay = useMemo(() => {
    const seedPorId = new Map(experts.map((e) => [e.id, e]));
    return profiles.map((p) => withSeedPresentation(p, seedPorId.get(p.id)));
  }, [profiles, experts]);

  /* Vínculos reversos doc → squads/perfis (chips "Usado por" e aviso ao apagar):
     derivados na hora dos `knowledgeIds` do estado vivo.

     ⚠️ Varre as DUAS coleções de cada lado. A origem tem só `squads`+`experts`
     porque lá o catálogo é um mock só; aqui `librarySquads` e `profiles` são o
     CORPUS (backend) e são justamente o que a biblioteca mostra — olhar apenas
     o seed esconderia todo vínculo real. `squadExpertPool` já é a união dos
     perfis, então serve de lista única deste lado.

     ⚠️ Varrer as duas NÃO é concatenar as duas: o mesmo squad vive nas DUAS coleções
     (`squad-opportunity-committee` é seed E corpus, com os mesmos `knowledgeIds`), e a
     concatenação crua rendia DOIS chips para a MESMA entidade — com nomes distintos, já
     que o seed o chama "Ranking de oportunidades" e o corpus, "Comitê de Oportunidades".
     Unifica por id com o corpus POR ÚLTIMO (mesma disciplina do `squadExpertPool`): ele é
     a fonte de verdade e é o nome que a aba Squads exibe. */
  const knowledgeUsedBy = (docId: string): string[] => {
    const squadPorId = new Map<string, ExpertSquad>();
    for (const squad of [...squads, ...librarySquads]) squadPorId.set(squad.id, squad);
    const nomes = [
      ...[...squadPorId.values()]
        .filter((s) => s.knowledgeIds?.includes(docId))
        .map((s) => s.name),
      ...squadExpertPool.filter((e) => e.knowledgeIds?.includes(docId)).map((e) => e.name),
    ];
    /* O rótulo é o que o chip mostra E a `key` do `.map` no KnowledgeDocPanel: dois nomes
       iguais são ruído visual e duplicate key, ainda que de entidades distintas. */
    return [...new Set(nomes)];
  };

  /* ── CRUD de experts ── */
  const handleSaveExpert = (values: ExpertFormValues) => {
    // squadIds vira participação nos times; o resto são campos do expert.
    const { squadIds, ...fields } = values;
    if (editingExpert) {
      const id = editingExpert.id;
      const allSkillIds = editingExpert.skills.map((s) => s.id);
      // Nas DUAS coleções: um perfil do corpus editado tem de refletir na aba Perfis,
      // e um expert do seed editado, na aba Times. O `.map` não adiciona onde o id
      // não existe, então cada `set` só age na coleção que tem aquele perfil.
      setExperts((prev) => prev.map((e) => (e.id === id ? { ...e, ...fields } : e)));
      setProfiles((prev) => prev.map((e) => (e.id === id ? { ...e, ...fields } : e)));
      // Sincroniza a participação do expert nos times marcados — entrada nova
      // habilita todas as habilidades do expert naquele time.
      // Nas duas coleções também aqui: sem isso, marcar/desmarcar um time no form de
      // expert deixaria de refletir na aba Squads, que agora lê de `librarySquads`.
      setSquads((prev) => syncExpertSquadMembership(prev, id, squadIds, allSkillIds));
      setLibrarySquads((prev) => syncExpertSquadMembership(prev, id, squadIds, allSkillIds));
      toast.success("Expert atualizado");
      return;
    }
    const seed = hashString(values.name);
    const newExpert: Expert = {
      // Unicidade contra as DUAS coleções: um id que colidisse com um perfil do
      // corpus faria a seleção/edição cair no registro errado na aba Perfis.
      id: uniqueCustomId(values.name, [...experts, ...profiles]),
      ...fields,
      kind: createKind,
      // Avatar de fallback (DiceBear) determinístico por nome — estável e
      // independente do tamanho da lista (não muda após exclusões).
      sexo: seed % 2 === 0 ? "Feminino" : "Masculino",
      idade: 35,
      tone: TONES[seed % TONES.length],
      skills: [],
    };
    // Nas DUAS coleções: em `profiles` para aparecer na aba Perfis (onde foi criado);
    // em `experts` para o time marcado conseguir resolvê-lo na aba Times, que continua
    // lendo de `experts`.
    setExperts((prev) => [...prev, newExpert]);
    setProfiles((prev) => [...prev, newExpert]);
    const entrarNosTimes = (prev: ExpertSquad[]) =>
      prev.map((squad) =>
        squadIds.includes(squad.id)
          ? {
              ...squad,
              members: [...squad.members, { expertId: newExpert.id, skillIds: [] }],
            }
          : squad,
      );
    setSquads(entrarNosTimes);
    setLibrarySquads(entrarNosTimes);
    toast.success("Expert criado", {
      description: "Adicione habilidades pelo catálogo quando estiverem prontas.",
    });
  };

  const handleDeleteExpert = async () => {
    if (!editingExpert) return;
    const ok = await confirm({
      title: "Excluir este expert?",
      description: "O expert será removido do catálogo e dos times em que participa.",
      confirmLabel: "Excluir",
      tone: "destructive",
    });
    if (!ok) return;
    const id = editingExpert.id;
    setExperts((prev) => prev.filter((e) => e.id !== id));
    setProfiles((prev) => prev.filter((e) => e.id !== id));
    setSquads((prev) => removeExpertFromSquads(prev, id));
    setLibrarySquads((prev) => removeExpertFromSquads(prev, id));
    // Limpa a seleção se o expert excluído estava aberto no detalhe.
    setSelection((prev) =>
      (prev?.kind === "expert" || prev?.kind === "skill" || prev?.kind === "artifact") &&
      prev.expertId === id
        ? null
        : prev,
    );
    setExpertDialogOpen(false);
    toast.success("Expert excluído");
  };

  /* ── CRUD de times ── */
  const handleSaveSquad = (values: SquadFormValues) => {
    if (editingSquad) {
      const id = editingSquad.id;
      // Nas DUAS coleções, pelo mesmo motivo de `handleSaveExpert`: o `.map` não adiciona
      // onde o id não existe, então cada `set` só age na coleção que tem aquele time.
      setSquads((prev) => prev.map((t) => (t.id === id ? { ...t, ...values } : t)));
      setLibrarySquads((prev) => prev.map((t) => (t.id === id ? { ...t, ...values } : t)));
      toast.success("Squad atualizado");
      return;
    }
    // Unicidade contra as DUAS coleções: um id que colidisse faria a seleção/edição cair no
    // registro errado na aba Squads.
    const novo: ExpertSquad = {
      id: uniqueCustomId(values.name, [...squads, ...librarySquads]),
      keywords: [],
      ...values,
    };
    // Em `librarySquads` para aparecer na aba Squads, que é ONDE o botão "+ Criar" vive; em
    // `squads` para Atividades e o dialog continuarem enxergando o time novo.
    setSquads((prev) => [...prev, novo]);
    setLibrarySquads((prev) => [...prev, novo]);
    toast.success("Squad criado");
  };

  const handleDeleteSquad = async () => {
    if (!editingSquad) return;
    const ok = await confirm({
      title: "Excluir este squad?",
      description: "O squad será removido do catálogo. Os experts permanecem.",
      confirmLabel: "Excluir",
      tone: "destructive",
    });
    if (!ok) return;
    setSquads((prev) => prev.filter((t) => t.id !== editingSquad.id));
    setLibrarySquads((prev) => prev.filter((t) => t.id !== editingSquad.id));
    setSelection(null);
    setSquadDialogOpen(false);
    toast.success("Squad excluído");
  };

  // Abre o form de criação já marcando o papel (Expert ou Stakeholder).
  const openCreate = (kind: ProfileKind) => {
    setEditingExpert(null);
    setCreateKind(kind);
    setExpertDialogOpen(true);
  };

  // Abre o dialog de edição de um expert.
  const openExpertEditor = (expert: Expert) => {
    setEditingExpert(expert);
    setExpertDialogOpen(true);
  };

  // Troca de aba (tabs no header) — dirige galeria + painel; limpa a seleção.
  const handleProfileTab = (tab: ProfilesTab) => {
    setProfileTab(tab);
    setSelection(null);
  };

  // Substantivo do form conforme o contexto (edição usa o kind do expert).
  const dialogKind = editingExpert ? editingExpert.kind : createKind;
  const dialogNoun = dialogKind === "stakeholder" ? "stakeholder" : "expert";

  /* Botão "+ Criar" contextual à seção ativa: expert / stakeholder abrem o form;
     persona encaminha para o flow existente em /personas.

     Só para quem cura a biblioteca (mjv-admin) — o acervo é da plataforma, não
     do cliente. Sai da árvore em vez de vir desabilitado: ver `canCurateLibrary`. */
  const renderHeaderActions = () => {
    if (!canCurate) return undefined;
    if (activeTab === "profiles") {
      if (profileTab === "persona") {
        return (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => navigate("/personas/briefing", { state: { startAt: "briefing" } })}
          >
            <Plus />
            Criar persona
          </Button>
        );
      }
      return (
        <Button variant="ghost" size="xs" onClick={() => openCreate(profileTab)}>
          <Plus />
          {profileTab === "stakeholder" ? "Criar stakeholder" : "Criar expert"}
        </Button>
      );
    }
    if (activeTab === "squads") {
      return (
        <Button
          variant="ghost"
          size="xs"
          onClick={() => {
            setEditingSquad(null);
            setSquadDialogOpen(true);
          }}
        >
          <Plus />
          Criar squad
        </Button>
      );
    }
    return undefined;
  };
  const headerActions = renderHeaderActions();

  /* Header só fora da home — o título corresponde à seção ativa. Na home o
     conteúdo central já apresenta o Squads. */
  const renderHeader = () => {
    if (activeTab === null) return null;
    if (activeTab === "profiles" || activeTab === "squads" || activeTab === "knowledge") {
      /* Perfis e Times: dois zones DISTINTOS que espelham o split do conteúdo.
         Esquerda (w-260 = largura da árvore): o título. Direita (flex-1 = coluna
         do grid): em Perfis a tabBar à esquerda; "+ Criar" sempre à direita
         (ml-auto) — sua largura não desloca as tabs. A borda inferior é o topo
         do <main>. */
      return (
        <div className="shrink-0 flex border-b border-border">
          <div className="flex w-[260px] shrink-0 items-end px-6 pb-3 pt-8">
            <h1 className="font-dm-sans text-[24px] font-semibold leading-tight tracking-[-0.02em]">
              {activeTabLabel}
            </h1>
          </div>
          <div className="flex flex-1 items-end gap-6 px-6 pt-12">
            {activeTab === "profiles" && (
              <Tabs
                value={profileTab}
                onValueChange={(value) => handleProfileTab(value as ProfilesTab)}
              >
                <TabsList variant="underline" size="xs" className="border-b-0">
                  <TabsTrigger value="expert">Experts</TabsTrigger>
                  <TabsTrigger value="stakeholder">Stakeholders</TabsTrigger>
                  <TabsTrigger value="persona">Personas Sintéticas</TabsTrigger>
                </TabsList>
              </Tabs>
            )}
            {activeTab === "knowledge" && (
              /* Sem tabs de tema (a árvore de pastas já navega): o header
                 carrega a busca e — só para quem cura o acervo — o "Enviar
                 arquivo". O input de arquivo vive dentro do explorer, e o botão
                 o aciona pelo ref. A busca fica para todos os papéis. */
              <div className="flex flex-1 items-center gap-2 pb-2">
                <div className="relative max-w-xs flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    aria-label="Buscar na biblioteca"
                    placeholder="Buscar por nome, descrição ou tag"
                    value={knowledgeQuery}
                    onChange={(e) => setKnowledgeQuery(e.target.value)}
                    className="h-8 pl-8 text-sm"
                  />
                </div>
                {canCurate && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="ml-auto"
                    onClick={() => knowledgeUploadRef.current?.()}
                  >
                    <Upload className="size-3.5" />
                    Enviar arquivo
                  </Button>
                )}
              </div>
            )}
            {headerActions && <div className="ml-auto shrink-0 pb-3">{headerActions}</div>}
          </div>
        </div>
      );
    }
    return (
      <div className="shrink-0 px-6 pb-2 pt-8">
        {/* mb-0 anula o mb-8 padrão do PageHeader. */}
        <PageHeader title={activeTabLabel} actions={headerActions} className="mb-0" />
      </div>
    );
  };

  /* Loading da seção ativa: o texto enquanto a leitura dela não volta, `null` quando já
     dá para mostrar a lista (spec `library-loading-requisicao-unica`, LLR-01..03).
     Conhecimento não tem rota própria (docs em memória); espera as listas de Squads e
     Perfis porque é delas que sai o "Usado por". Sessões tem loading próprio. */
  const sectionLoading = sectionLoadingText(activeTab, corpusSquads.loading, library.loading);

  /* Conteúdo da seção ativa. Função (chamada em `{renderSection()}`) e não
     subcomponente: a árvore continua a mesma, então nada remonta. */
  const renderSection = () => {
    if (activeTab === null) {
      return (
        <ScrollArea className="min-h-0 flex-1">
          <LibraryOverview
            onSquads={() => setTab("squads")}
            onProfiles={() => setTab("profiles")}
            onSessions={() => setTab("activity")}
          />
        </ScrollArea>
      );
    }
    if (sectionLoading) {
      return (
        <div
          role="status"
          className="flex min-h-0 flex-1 items-center justify-center gap-2 text-sm text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin text-primary" />
          {sectionLoading}
        </div>
      );
    }
    if (activeTab === "squads") {
      return (
        <div className="min-h-0 flex-1">
          {/* Árvore de pastas (squad → expert → instrumentos) + detalhe, igual
              Perfis — navegação master-detail consistente entre as duas abas. */}
          <SquadsExplorer
            squads={librarySquads}
            experts={squadExpertPool}
            selection={selection}
            onSelect={setSelection}
            /* Falha da rota não é catálogo vazio (22/10): até aqui um 500 ou 401 aparecia
               como "Nenhum squad no catálogo ainda". */
            emptyState={
              corpusSquads.error && librarySquads.length === 0 ? (
                <p role="alert" className="py-8 text-center text-sm text-muted-foreground">
                  Não foi possível carregar os squads. Recarregue a página para tentar de novo.
                </p>
              ) : undefined
            }
          />
        </div>
      );
    }
    if (activeTab === "knowledge") {
      return (
        <div className="min-h-0 flex-1">
          {/* Biblioteca — árvore de pastas + grid/detalhe; busca e upload
              chegam do header acima (ordenar/editar ficam na árvore). */}
          <KnowledgeExplorer
            query={knowledgeQuery}
            usedBy={knowledgeUsedBy}
            uploadTriggerRef={knowledgeUploadRef}
            canUpload={canCurate}
          />
        </div>
      );
    }
    if (activeTab === "profiles") {
      return (
        <div className="min-h-0 flex-1">
          <ExpertsExplorer
            experts={profilesForDisplay}
            personaGroups={MOCK_PERSONA_GROUPS}
            selection={selection}
            onSelect={setSelection}
            profileTab={profileTab}
            onResetSelection={() => setSelection(null)}
            onEditExpert={openExpertEditor}
            searchable
          />
        </div>
      );
    }
    return (
      <ScrollArea className="min-h-0 flex-1 border-t border-border">
        <div className="p-6">
          <LibrarySessions squads={squads} experts={experts} />
        </div>
      </ScrollArea>
    );
  };

  return (
    <PageSidebarLayout
      sidebar={
        hideAside ? null : (
          <LibraryAside
            activeTab={activeTab}
            onSelectTab={setTab}
            tabs={asideTabs}
            /* Sem home no demo: a rota-base do perfil é Squads, não o Overview. */
            onHome={isDemoFebraban ? undefined : goHome}
          />
        )
      }
      collapsible={!hideAside}
      collapsed={asideCollapsed}
      onCollapsedChange={setAsideCollapsed}
    >
      <div className="flex h-full min-h-0 flex-col">
        {renderHeader()}
        {renderSection()}
      </div>

      <ExpertFormDialog
        open={expertDialogOpen}
        onOpenChange={setExpertDialogOpen}
        expert={editingExpert}
        squads={squads}
        onSave={handleSaveExpert}
        /* Excluir só em perfil criado pelo usuário: o corpus é read-only (a rota é
           GET-only e a ingestão é por script), então excluir um agente de lá sumiria
           da tela e voltaria no reload. O dialog não renderiza o botão sem `onDelete`. */
        onDelete={
          editingExpert && isCustomProfile(editingExpert.id) ? handleDeleteExpert : undefined
        }
        kindNoun={dialogNoun}
      />
      <SquadFormDialog
        open={squadDialogOpen}
        onOpenChange={setSquadDialogOpen}
        squad={editingSquad}
        experts={experts}
        onSave={handleSaveSquad}
        onDelete={editingSquad ? handleDeleteSquad : undefined}
      />
    </PageSidebarLayout>
  );
}
