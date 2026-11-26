import type { LucideIcon } from "lucide-react";
import { ListItem } from "@aira/ui/components/list-item";
import type { ArtifactRowAction } from "@aira/ui/components/artifact-row";
import { FILE_TYPE_ICONS } from "@/components/shared/tree-icons";
import { ShelfRowActions } from "@/components/shared/ShelfRowActions";
import { knowledgeCategoryLabel, type KnowledgeDoc, type KnowledgeDocType } from "@/features/knowledge/knowledge-nav";

/** Ícone por tipo de arquivo — a MESMA tabela das árvores (`tree-icons`), só
    estreitada para os tipos que um doc da biblioteca pode ter. Reexportado
    porque a árvore de pastas do explorer já o consome por este nome. */
export const KNOWLEDGE_TYPE_ICONS: Record<KnowledgeDocType, LucideIcon> =
  FILE_TYPE_ICONS as Record<KnowledgeDocType, LucideIcon>;

/**
 * Linha da lista de documentos — `ListItem` do DS (ícone + nome) dentro de um
 * `<article>`, pra a lista seguir navegável por leitor de tela. Era um card de
 * grade: virou linha porque o nome é o que se compara aqui, e a grade obrigava
 * a varrer duas colunas pra ler uma sequência.
 *
 * Uma linha, um dado: descrição, tamanho e data SAÍRAM (2026-09-02). Numa lista
 * de 36 itens eles empilhavam três leituras por linha e o nome — o único
 * critério de escolha — deixava de ser o que salta. Todos continuam no painel
 * de detalhe, que é onde se lê um documento, não onde se procura.
 *
 * Na ponta fica a pasta, que vira o ⋮ no hover (`ShelfRowActions`) com as
 * MESMAS ações da árvore. Doc do corpus não tem ações: a ponta é só o texto.
 *
 * Full bleed e sem moldura nenhuma: nem o cartão que embrulhava a lista
 * (moldura + canto + `bg-card`), nem o divisor entre as linhas. O texto se
 * alinha pelo `px-6`, a mesma calha do título no header, e o que separa uma
 * linha da outra é o realce de hover — o item que está sob o ponteiro é o único
 * que precisa de contorno.
 *
 * O `<li>` é desta linha (e não do container) pra o consumidor só precisar do
 * `<ul>` — mesma divisão do MethodShelf.
 */
export function KnowledgeDocRow({
  doc,
  onOpen,
  categoryLabel,
  actions = [],
}: {
  doc: KnowledgeDoc;
  onOpen?: (doc: KnowledgeDoc) => void;
  /** Label da pasta (as pastas são renomeáveis no mock); fallback no catálogo. */
  categoryLabel?: string;
  /** Itens do ⋮ — os mesmos que a árvore dá ao doc. Vazio = sem menu. */
  actions?: ArtifactRowAction[];
}) {
  const Icon = KNOWLEDGE_TYPE_ICONS[doc.type];
  return (
    <li className="min-w-0">
      <article
        aria-label={doc.name}
        // `group`: é o hover da LINHA que troca a pasta pelo ⋮ na ponta.
        // Arrastável pra uma pasta da árvore (payload = id do doc, mesmo
        // contrato do nodeDragData/onNodeDrop da ArtifactTree).
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData("text/plain", doc.id);
          e.dataTransfer.effectAllowed = "move";
        }}
        className="group flex min-w-0 items-center gap-2 px-6 transition-colors hover:bg-accent/10"
      >
        <button
          type="button"
          onClick={() => onOpen?.(doc)}
          className="flex min-w-0 flex-1 items-center py-3 text-left outline-none"
        >
          <ListItem
            className="w-full gap-3"
            leading={<Icon className="size-4 shrink-0 text-muted-foreground" />}
            title={<span className="text-sm font-medium text-foreground">{doc.name}</span>}
          />
        </button>
        <ShelfRowActions
          idle={categoryLabel ?? knowledgeCategoryLabel(doc.category)}
          actions={actions}
        />
      </article>
    </li>
  );
}
