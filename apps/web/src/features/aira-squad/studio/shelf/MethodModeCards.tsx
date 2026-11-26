import { Folder, ListChecks, TrendingUpDown } from "lucide-react";
import {
  CatalogCard,
  CatalogCount,
  CatalogCountSeparator,
  CatalogCreateCard,
  CatalogGrid,
} from "@aira/ui/components/catalog-card";
import { CodeBlock, CodeBlockCopyButton } from "@aira/ui/components/code-block";
import { IconButton } from "@aira/ui/components/icon-button";
import { SectionCard } from "@aira/ui/components/section-card";
import { Download, Pencil } from "lucide-react";
import type { ArtifactRowAction } from "@aira/ui/components/artifact-row";
import { ShelfRowActions } from "@/components/shared/ShelfRowActions";
import { ChatMarkdown } from "@/features/workspaces/components/ChatMarkdown";
import { SOB_A_TRILHA } from "../../components/Moldura";
import type { StudioMethod } from "../lib/studio-types";
import { methodCard } from "./method-card";

/**
 * A estante de métodos em dois andares: os MODOS como grade de cards, e o modo
 * aberto como pilha dos cards `.md` daquele modo.
 *
 * Por que dois andares, e por que aqui e não nos Dossiês (usuário, 2026-09-04):
 * método é sempre um `.md` — os 43 do corpus são arquivos planos em
 * `library/knowledge/methods/`. Dossiê não: ele mistura pdf, xlsx e docx, e uma
 * pilha de blocos que abrem só funciona quando TUDO abre. A pilha é desta tela.
 *
 * O modo é a "pasta" e não existe em disco: `modes` é o facetamento que o motor
 * usa para escolher método, e um método com três modos aparece nos três cards.
 * É faceta, não pasta — e por isso a soma dos cards é maior que 43.
 */

/** O que a grade precisa saber de um modo. Montado por quem já agrupa. */
export interface MethodMode {
  id: string;
  label: string;
  methods: StudioMethod[];
}

/**
 * A grade de modos.
 *
 * Um card diz o nome do modo, quantos métodos ele reúne e os primeiros nomes —
 * é o que deixa reconhecer o modo sem abri-lo. Não há descrição por modo no
 * corpus, e escrever oito frases aqui seria inventar conteúdo que ninguém
 * curou; os nomes dos métodos são o resumo mais honesto que o dado permite.
 */
export function MethodModeCards({
  modes,
  onOpen,
  onCreate,
}: {
  modes: MethodMode[];
  onOpen: (modeId: string) => void;
  /** Card fantasma de criar, primeiro da grade; ausente = grade só de leitura.
      Cria um MÉTODO, não um modo: o modo vem do frontmatter dos cards e não se
      cria sozinho, e o método novo (sem `modes`) aparece no card "Sem modo". */
  onCreate?: () => void;
}) {
  if (modes.length === 0) {
    return (
      <p className="p-6 py-12 text-center text-sm text-muted-foreground">
        Nenhum método por aqui. Ajuste a busca.
      </p>
    );
  }

  return (
    <CatalogGrid className={`p-6 ${SOB_A_TRILHA}`}>
      {/* Card fantasma — o "+ Criar" tracejado do wireframe (11/09), primeiro
          da grade como na prateleira de squads e na galeria de agentes. */}
      {onCreate && <CatalogCreateCard onClick={onCreate}>Criar método</CatalogCreateCard>}
      {modes.map((modo) => {
        const total = modo.methods.length;
        const amostra = modo.methods.slice(0, 4).map((m) => m.name);
        const rubricas = modo.methods.filter((m) => m.kind === "rubric").length;
        return (
          /* Os nomes no lugar da descrição: dois deles bastam para saber se é
             este o modo que se procura. O ícone é o da seção (`library-nav`),
             e a rubrica conta com o `ListChecks`, porque ela é uma lista de
             critérios e não uma técnica. */
          <CatalogCard
            key={modo.id}
            icon={<TrendingUpDown />}
            name={modo.label}
            description={
              <>
                {amostra.join(" · ")}
                {total > amostra.length && " …"}
              </>
            }
            footer={
              <>
                <CatalogCount icon={TrendingUpDown} n={total} singular="método" plural="métodos" />
                {rubricas > 0 && (
                  <>
                    <CatalogCountSeparator />
                    <CatalogCount icon={ListChecks} n={rubricas} singular="rubrica" plural="rubricas" />
                  </>
                )}
              </>
            }
            onClick={() => onOpen(modo.id)}
          />
        );
      })}
    </CatalogGrid>
  );
}

/**
 * O modo aberto: um card com os `.md` daquele modo empilhados, cada um abrindo
 * onde está.
 *
 * Os blocos nascem FECHADOS — Investigação sozinho reúne 34 métodos, e abrir
 * todos entrega 34 cards a quem só quer achar um. O NOME abre o detalhe (é lá
 * que se edita e se vê quem usa); o chevron ao lado só mostra o corpo.
 *
 * ⚠ O corpo é o card RECONSTRUÍDO do frontmatter (`methodCard`), e não o `.md`
 * do repositório: a fixture do corpus não carrega o texto do método — ela
 * carrega o da slice de dossiê (`slice.body`), mas não o do método. São ~10
 * linhas onde o arquivo real tem dezenas. Registrado para o back em
 * `docs/superpowers/specs/2026-09-04-plano-do-squad-o-que-o-motor-precisa.md`.
 */
export function MethodModeStack({
  mode,
  onOpenMethod,
  onEditMethod,
  onDownload,
  methodActions,
  agentsUsing,
}: {
  mode: MethodMode;
  onOpenMethod: (slug: string) => void;
  /** O Editar da linha, à direita do copiar: abre o detalhe já no código (18/09). */
  onEditMethod?: (slug: string) => void;
  onDownload: (method: StudioMethod) => void;
  methodActions: (method: StudioMethod) => ArtifactRowAction[];
  /** Agentes que declaram o método — a mesma contagem do detalhe. */
  agentsUsing?: (slug: string) => string[] | undefined;
}) {
  return (
    <div className={`flex flex-col gap-3 p-6 ${SOB_A_TRILHA}`}>
      <SectionCard
        variant="stack"
        icon={Folder}
        title={mode.label}
        meta={`${mode.methods.length} ${mode.methods.length === 1 ? "método" : "métodos"}`}
      >
        {mode.methods.map((metodo) => (
          <MetodoDoModo
            key={metodo.slug}
            method={metodo}
            onOpen={onOpenMethod}
            onEdit={onEditMethod}
            onDownload={onDownload}
            actions={methodActions(metodo)}
            agents={agentsUsing?.(metodo.slug)}
          />
        ))}
      </SectionCard>
    </div>
  );
}

function MetodoDoModo({
  method,
  onOpen,
  onEdit,
  onDownload,
  actions,
  agents,
}: {
  method: StudioMethod;
  onOpen: (slug: string) => void;
  onEdit?: (slug: string) => void;
  onDownload: (method: StudioMethod) => void;
  actions: ArtifactRowAction[];
  agents?: string[];
}) {
  const card = methodCard(method);
  const linhas = card.split("\n").length;
  const meta = [
    `${linhas} ${linhas === 1 ? "linha" : "linhas"}`,
    agents?.length ? `${agents.length} ${agents.length === 1 ? "agente" : "agentes"}` : null,
    method.kind === "rubric" ? "rubrica" : null,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    /* `<article aria-label>` por método — cada bloco é um item nomeado, e a
       navegação por regiões percorre método a método, como a lista fazia. */
    <article aria-label={method.name} className="border-b border-border last:border-b-0">
      <CodeBlock
        frame="plain"
        collapsible
        defaultOpen={false}
        title={
          <button
            type="button"
            onClick={() => onOpen(method.slug)}
            className="min-w-0 truncate rounded-sm text-left outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            {method.slug}.md
          </button>
        }
        meta={meta}
        language="markdown"
        value={card}
        maxHeight={420}
        copyable={false}
        actions={
          <>
            <IconButton size="xs" label="Baixar" onClick={() => onDownload(method)}>
              <Download />
            </IconButton>
            <CodeBlockCopyButton value={card} />
            {onEdit && (
              <IconButton size="xs" label="Editar" onClick={() => onEdit(method.slug)}>
                <Pencil />
              </IconButton>
            )}
            <ShelfRowActions idle={null} actions={actions} />
          </>
        }
      >
        <div className="p-4">
          <ChatMarkdown content={`# ${method.name}\n\n${method.description}`} />
        </div>
      </CodeBlock>
    </article>
  );
}
