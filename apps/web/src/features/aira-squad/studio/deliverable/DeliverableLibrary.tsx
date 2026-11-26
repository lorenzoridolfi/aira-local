import { useMemo, useState, type ReactNode } from "react";
import { LayoutTemplate } from "lucide-react";
import { CatalogCard, CatalogGrid } from "@aira/ui/components/catalog-card";
import { Chip } from "@aira/ui/components/chip";
import { ScrollArea } from "@aira/ui/components/scroll-area";
import { ArtifactTree, toggleOpen, type TreeNode } from "@aira/ui/patterns/artifact-tree";
import { folderIcon } from "@/components/shared/tree-icons";
import { Moldura, SOB_A_TRILHA, Trilha } from "../../components/Moldura";
import { plural } from "../../lib/readout";
import type { ModulosCorpus, StudioModulo } from "../lib/modulos";
import { nomeDoTemplate, TEMPLATES, templateComposto, type TemplateInfo } from "../lib/templates";
import { ComponenteCard } from "./ComponenteCard";
import { ComponenteDetail } from "./ComponenteDetail";
import { ContagemDoTemplate } from "./ContagemDoTemplate";

/**
 * As duas BIBLIOTECAS da aba Entregável (10/09, mais tarde), na `Moldura` de
 * Dossiês, Métodos e Agentes: coluna da esquerda que navega e filtra, cards à
 * direita. Em Templates o detalhe abre no lugar dos cards; em Componentes
 * (desde 18/09) nada abre: a ficha é o painel de prévia à direita da grade,
 * que segue o card sob o mouse.
 *
 * Não existe "Deste squad" (usuário, 10/09, ainda mais tarde: "devo navegar
 * pelo template e poder editar o template; o Deste squad é como se fosse o
 * módulo de edição"). O template EM USO pelo squad é o editor: abre com a
 * Estrutura editável à esquerda do documento, e é onde a aba cai ao abrir.
 * As outras estruturas se mostram só para ler: desde 05/11 a biblioteca não
 * troca a estrutura do squad (o "Usar neste squad" saiu: a estrutura é do squad
 * e se edita nele); ela se consulta, e a em uso se renomeia e se edita.
 *
 * A coluna é a `ArtifactTree` das outras bibliotecas (15/09), com a `Trilha`
 * no topo ("7 estruturas / 4 compostas"), cujo primeiro passo volta a todas.
 * Estruturas: duas pastas, `Compostas` e `Fechadas`; clicar na pasta abre e
 * filtra a grade, como o modo em Métodos, sem ⋮ na linha. Componentes: a
 * coluna agrupa por origem e por estrutura. A busca do
 * cabeçalho atravessa as duas: com termo, a coluna deixa de filtrar e a grade
 * fica plana, como em Dossiês.
 */

/** Ícone de linha da árvore, na medida dos de `tree-icons`. */
const ICONE = "size-3.5 shrink-0 text-muted-foreground";

function Vazio({ children }: { children: ReactNode }) {
  return <p className="p-6 py-12 text-center text-small text-muted-foreground">{children}</p>;
}

const bate = (termo: string, ...textos: (string | undefined)[]) => {
  const t = termo.trim().toLowerCase();
  if (!t) return true;
  return textos.some((x) => x?.toLowerCase().includes(t));
};

/* ────────────────────────── templates ────────────────────────── */

type FiltroDeTemplate = "todos" | "compostos" | "fechados";

const GRUPO = (f: Exclude<FiltroDeTemplate, "todos">) => `grupo:${f}`;
const TEMPLATE = (path: string) => `template:${path}`;

type NoDeTemplate =
  | { tipo: "filtro"; filtro: FiltroDeTemplate }
  | { tipo: "template"; path: string };

export function TemplatesLibrary({
  header,
  corpus,
  busca,
  templateAtual,
  aberto,
  onAbrir,
  seletor,
  aviso,
  renderDetalhe,
  nomeDe = nomeDoTemplate,
  templates = TEMPLATES,
}: {
  header: ReactNode;
  corpus: ModulosCorpus;
  busca: string;
  templateAtual: string | null;
  /** O template aberto no detalhe; null = a grade. */
  aberto: string | null;
  onAbrir: (path: string | null) => void;
  /** O squad da estrutura, no canto direito da trilha, na grade e no detalhe. */
  seletor?: ReactNode;
  /** Uma linha acima da grade (o squad sem template). */
  aviso?: ReactNode;
  /** O detalhe de um template, montado por quem sabe o que o squad escolheu. */
  renderDetalhe: (path: string) => ReactNode;
  /** O nome de cada estrutura, com o que ela ganhou ao ser renomeada (26/10):
      vale na coluna, na trilha, no card e na busca. */
  nomeDe?: (path: string) => string;
  /** Os templates que a biblioteca lista (02/11: os do banco, `templatesDaBiblioteca`);
      sem a prop, todos os do dicionário. */
  templates?: readonly TemplateInfo[];
}) {
  const [filtro, setFiltro] = useState<FiltroDeTemplate>("todos");
  const [abertos, setAbertos] = useState<Set<string>>(
    () => new Set([GRUPO("compostos"), GRUPO("fechados")]),
  );

  const compostos = templates.filter((t) => templateComposto(t.path, corpus));
  const fechados = templates.filter((t) => !templateComposto(t.path, corpus));
  const buscando = busca.trim() !== "";
  const lista = (
    buscando ? templates : filtro === "compostos" ? compostos : filtro === "fechados" ? fechados : templates
  ).filter((t) => bate(busca, nomeDe(t.path), t.descricao));

  const filtrar = (f: FiltroDeTemplate) => {
    setFiltro(f);
    onAbrir(null);
  };

  const item = (t: TemplateInfo): TreeNode => {
    const emUso = t.path === templateAtual;
    return {
      id: TEMPLATE(t.path),
      name: nomeDe(t.path),
      kind: "file",
      icon: <LayoutTemplate className={ICONE} />,
      meta: emUso ? "em uso" : undefined,
      source: { tipo: "template", path: t.path } satisfies NoDeTemplate,
    };
  };
  const grupo = (f: Exclude<FiltroDeTemplate, "todos">, rotulo: string, itens: TemplateInfo[]): TreeNode => ({
    id: GRUPO(f),
    name: rotulo,
    kind: "folder",
    icon: folderIcon(abertos.has(GRUPO(f))),
    meta: itens.length,
    source: { tipo: "filtro", filtro: f } satisfies NoDeTemplate,
    children: itens.map(item),
  });
  const nos: TreeNode[] = [grupo("compostos", "Compostas", compostos), grupo("fechados", "Fechadas", fechados)];

  /* O template aberto que a tela conhece: um da biblioteca ou, mesmo fora dela, o em uso
     (29/10: o squad lido do banco pode usar um template que o front não lista, e a
     Estrutura dele abre igual, pelo que o squad declarou). */
  const abertoConhecido = aberto !== null && (aberto === templateAtual || templates.some((t) => t.path === aberto));
  const voltarAoGrupo = () => onAbrir(null);
  /* O seletor do squad da estrutura fecha a linha da trilha, no canto (26/10, do PC). O
     "Usar neste squad", que morava na ficha, saiu em 05/11. */
  const trilha = (
    <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
      <Trilha
        passos={[
          { rotulo: plural(templates.length, "estrutura", "estruturas"), onClick: () => filtrar("todos") },
          ...(filtro === "compostos"
            ? [{ rotulo: plural(compostos.length, "composta", "compostas"), onClick: voltarAoGrupo }]
            : []),
          ...(filtro === "fechados"
            ? [{ rotulo: plural(fechados.length, "fechada", "fechadas"), onClick: voltarAoGrupo }]
            : []),
          ...(abertoConhecido && aberto ? [{ rotulo: nomeDe(aberto) }] : []),
        ]}
      />
      {seletor && <div className="flex shrink-0 items-center gap-2">{seletor}</div>}
    </div>
  );
  const arvore = (
    <ArtifactTree
      nodes={nos}
      mode="navigate"
      size="xs"
      openIds={abertos}
      onToggleOpen={(id) => setAbertos((prev) => toggleOpen(prev, id))}
      selectedId={aberto ? TEMPLATE(aberto) : buscando || filtro === "todos" ? undefined : GRUPO(filtro)}
      onActivate={(node) => {
        const no = node.source as NoDeTemplate;
        if (no.tipo === "template") onAbrir(no.path);
        else filtrar(no.filtro);
      }}
    />
  );

  return (
    <Moldura header={header} trilha={trilha} arvore={arvore} arvoreLabel="Grupos de estruturas">
      {/* Sem a linha de volta: a coluna da esquerda lista todo template, e
          é por ela que se troca (usuário, 10/09, fim). */}
      {aberto && abertoConhecido ? (
        renderDetalhe(aberto)
      ) : (
        <ScrollArea className="min-h-0 flex-1">
          {aviso}
          {lista.length === 0 ? (
            <Vazio>Nenhuma estrutura com esse nome.</Vazio>
          ) : (
            /* Com o aviso de "sem estrutura", é ele que fica sob a trilha, e a
               grade guarda o respiro de quem vem depois de outro bloco. */
            <CatalogGrid className={aviso ? "p-6" : `p-6 ${SOB_A_TRILHA}`}>
              {lista.map((t) => (
                <TemplateCard
                  key={t.path}
                  info={t}
                  nome={nomeDe(t.path)}
                  corpus={corpus}
                  emUso={t.path === templateAtual}
                  onOpen={() => onAbrir(t.path)}
                />
              ))}
            </CatalogGrid>
          )}
        </ScrollArea>
      )}
    </Moldura>
  );
}

function TemplateCard({
  info,
  nome,
  corpus,
  emUso,
  onOpen,
}: {
  info: TemplateInfo;
  /** O nome da estrutura, com o que ela ganhou ao ser renomeada. */
  nome: string;
  corpus: ModulosCorpus;
  emUso: boolean;
  onOpen: () => void;
}) {
  return (
    <CatalogCard
      icon={<LayoutTemplate />}
      name={nome}
      label={`${nome}${emUso ? ", em uso" : ""}`}
      aside={
        emUso && (
          <Chip variant="outline" size="xs">
            em uso
          </Chip>
        )
      }
      description={info.descricao}
      footer={<ContagemDoTemplate path={info.path} corpus={corpus} />}
      onClick={onOpen}
    />
  );
}

/* ────────────────────────── componentes ────────────────────────── */

const ORIGENS: readonly { origem: StudioModulo["origem"]; rotulo: string }[] = [
  { origem: "metodo", rotulo: "De método" },
  { origem: "orquestrador", rotulo: "Da síntese" },
  { origem: "sistema", rotulo: "Do sistema" },
];

type FiltroDeComponente =
  | { tipo: "todos" }
  | { tipo: "origem"; origem: StudioModulo["origem"] }
  | { tipo: "template"; path: string };

const POR_TEMPLATE = "por-template";
const ORIGEM = (o: StudioModulo["origem"]) => `origem:${o}`;
const DO_TEMPLATE = (path: string) => `por-template/${path}`;

export function ComponentesLibrary({
  header,
  corpus,
  busca,
  nomeDe = nomeDoTemplate,
}: {
  header: ReactNode;
  corpus: ModulosCorpus;
  busca: string;
  /** O nome de cada estrutura, com o que ela ganhou ao ser renomeada (26/10). */
  nomeDe?: (path: string) => string;
}) {
  const [filtro, setFiltro] = useState<FiltroDeComponente>({ tipo: "todos" });
  const [abertos, setAbertos] = useState<Set<string>>(() => new Set([POR_TEMPLATE]));
  /** O último card sob o mouse (ou focado): o que a prévia à direita mostra. */
  const [visto, setVisto] = useState<string | null>(null);
  /* Com um prompt em edição a ficha para de seguir o mouse: passar pela grade a
     caminho do Salvar trocaria de componente e levaria o rascunho junto. */
  const [editando, setEditando] = useState(false);

  const todos = useMemo(
    () => Object.values(corpus.modulos).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    [corpus],
  );
  const buscando = busca.trim() !== "";
  const lista = todos.filter((m) => {
    if (!bate(busca, m.nome, m.descricao, m.slug)) return false;
    if (buscando || filtro.tipo === "todos") return true;
    if (filtro.tipo === "origem") return m.origem === filtro.origem;
    return corpus.layouts[filtro.path]?.modulos.includes(m.slug) ?? false;
  });

  const idDoFiltro = (f: FiltroDeComponente) =>
    f.tipo === "todos" ? undefined : f.tipo === "origem" ? ORIGEM(f.origem) : DO_TEMPLATE(f.path);
  const escolher = (f: FiltroDeComponente) => setFiltro(f);
  const compostos = TEMPLATES.filter((t) => corpus.layouts[t.path]);

  const nos: TreeNode[] = [
    ...ORIGENS.flatMap(({ origem, rotulo }) => {
      const n = todos.filter((m) => m.origem === origem).length;
      if (n === 0) return [];
      return [
        {
          id: ORIGEM(origem),
          name: rotulo,
          meta: n,
          source: { tipo: "origem", origem } satisfies FiltroDeComponente,
        },
      ];
    }),
    /* Sem `source`: a pasta só abre e fecha, e o filtro é cada template. */
    {
      id: POR_TEMPLATE,
      name: "Por estrutura",
      kind: "folder",
      icon: folderIcon(abertos.has(POR_TEMPLATE)),
      children: compostos.map((t) => ({
        id: DO_TEMPLATE(t.path),
        name: nomeDe(t.path),
        kind: "file" as const,
        icon: <LayoutTemplate className={ICONE} />,
        meta: corpus.layouts[t.path].modulos.length,
        source: { tipo: "template", path: t.path } satisfies FiltroDeComponente,
      })),
    },
  ];

  const arvore = (
    <ArtifactTree
      nodes={nos}
      mode="navigate"
      size="xs"
      openIds={abertos}
      onToggleOpen={(id) => setAbertos((prev) => toggleOpen(prev, id))}
      selectedId={buscando ? undefined : idDoFiltro(filtro)}
      onActivate={(node) => escolher(node.source as FiltroDeComponente)}
    />
  );

  /* A PRÉVIA à direita da grade (2026-09-17, à noite). De manhã a segunda
     coluna listava o recorte nome a nome, à esquerda dos cards, na moldura da
     Estrutura; o usuário a mandou para a direita e disse que "não será mais
     um sidebar e sim um preview". O card já diz o nome (é miniatura e nome,
     `ComponenteCard`), e o painel É a ficha (`ComponenteDetail`: nome, o
     bloco real e os prompts; a situação no squad com o Adicionar saiu em
     18/09) do card sob o mouse:
     sem mouse fica o último visto, ao entrar o primeiro da lista, e quando o
     recorte tira o visto da lista a prévia volta ao primeiro dela. O card não
     abre nada ao clique (usuário, 18/09): a ficha à parte, com a volta
     `‹ nome`, saiu, e o painel dobrou de largura (768px) para a ficha caber. */
  const previa = lista.find((m) => m.slug === visto) ?? lista[0];

  return (
    <Moldura
      header={header}
      trilha={
        <Trilha
          passos={[
            { rotulo: plural(todos.length, "componente", "componentes"), onClick: () => escolher({ tipo: "todos" }) },
            ...(filtro.tipo === "origem"
              ? [{ rotulo: `${lista.length} ${ORIGENS.find((o) => o.origem === filtro.origem)!.rotulo.toLowerCase()}` }]
              : []),
            ...(filtro.tipo === "template" ? [{ rotulo: nomeDe(filtro.path) }] : []),
          ]}
        />
      }
      arvore={arvore}
      arvoreLabel="Grupos de componentes"
      /* O painel da ficha sobe até a borda de cima da moldura, ao lado da
         trilha (usuário, 18/09: "encostando na linha"). */
      painel={
        previa && (
          <aside
            aria-label={`Prévia de ${previa.nome}`}
            className="flex h-full min-h-0 w-[48rem] shrink-0 flex-col border-l border-border/50 bg-muted/30"
          >
            <ComponenteDetail slug={previa.slug} corpus={corpus} onEditandoChange={setEditando} />
          </aside>
        )
      }
    >
      <div className="flex min-h-0 min-w-0 flex-1">
        <ScrollArea className="min-h-0 min-w-0 flex-1">
          {lista.length === 0 ? (
            <Vazio>Nenhum componente com esse nome.</Vazio>
          ) : (
            <CatalogGrid className={`p-6 ${SOB_A_TRILHA}`}>
              {lista.map((m) => (
                <ComponenteCard
                  key={m.slug}
                  slug={m.slug}
                  nome={m.nome}
                  corpus={corpus}
                  aceso={m.slug === previa?.slug}
                  onVer={() => {
                    if (!editando) setVisto(m.slug);
                  }}
                />
              ))}
            </CatalogGrid>
          )}
        </ScrollArea>
      </div>
    </Moldura>
  );
}
