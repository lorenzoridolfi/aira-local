/**
 * A árvore da coluna de squads: um nível, só o nome, e o ⋮ com os gestos do squad.
 * A MESMA na aba Squads do Studio, nos Arquivados e na seção Squads da aba do cliente
 * (20/10): até ali a do cliente desenhava a própria árvore, com um ícone de pessoas
 * que a da aba Squads não tem e sem gesto nenhum, e as duas colunas pareciam peças
 * diferentes. Os itens do menu moram aqui (`ITEM_DO_MENU`) para o rótulo e o ícone de
 * cada gesto serem um só, em qualquer coluna que os ofereça.
 */
import { Archive, ArchiveRestore, Trash2, Unlink } from "lucide-react";

import type { ArtifactRowAction } from "@aira/ui/components/artifact-row";
import { ArtifactTree } from "@aira/ui/patterns/artifact-tree";
import type { StudioSquad } from "../lib/studio-types";

/** O nome na coluna e no seletor do header: o slug enquanto o squad em branco não tem
    nome (um item sem texto não se escolhe). */
export function nomeDoSquad(squad: { name: string; slug: string }): string {
  return squad.name.trim() || squad.slug;
}

/** Os gestos do acervo que o `ComposeView` empresta às colunas: arquivar não pergunta,
    excluir confirma. */
export interface GestosDoSquad {
  arquivar: (squad: StudioSquad) => void;
  excluir: (squad: StudioSquad) => void;
  /** Os marcados da grade, de uma vez; devolvem os slugs que fizeram. Sem os dois a
      grade da aba do cliente não tem checkbox. */
  arquivarVarios?: (squads: readonly StudioSquad[]) => Promise<string[]>;
  excluirVarios?: (squads: readonly StudioSquad[]) => Promise<string[]>;
  /** Um gesto em curso: as ações dos marcados ficam apagadas. */
  ocupado?: boolean;
}

export const ITEM_DO_MENU = {
  restaurar: (fazer: () => void): ArtifactRowAction => ({
    id: "restore",
    label: "Restaurar",
    icon: <ArchiveRestore className="size-3.5" />,
    onSelect: fazer,
  }),
  arquivar: (fazer: () => void): ArtifactRowAction => ({
    id: "archive",
    label: "Arquivar",
    icon: <Archive className="size-3.5" />,
    onSelect: fazer,
  }),
  /** Tira o squad do cliente, não do acervo: ele segue nas outras abas. Um verbo só,
      como os vizinhos: com o nome do cliente o item quebrava no menu de 176px, e a aba
      e a trilha já dizem de quem é a lista. */
  desassociar: (fazer: () => void): ArtifactRowAction => ({
    id: "unlink",
    label: "Desassociar",
    icon: <Unlink className="size-3.5" />,
    onSelect: fazer,
  }),
  excluir: (fazer: () => void): ArtifactRowAction => ({
    id: "delete",
    label: "Excluir",
    icon: <Trash2 className="size-3.5" />,
    tone: "destructive",
    onSelect: fazer,
  }),
};

/** O ⋮ de um squad do acervo: Arquivar, o Desassociar que a aba do cliente acrescenta,
    e Excluir por último, como em todo menu com gesto destrutivo. */
export function acoesDoSquad(
  squad: StudioSquad,
  gestos: GestosDoSquad,
  desassociar?: ArtifactRowAction,
): ArtifactRowAction[] {
  return [
    ITEM_DO_MENU.arquivar(() => gestos.arquivar(squad)),
    ...(desassociar ? [desassociar] : []),
    ITEM_DO_MENU.excluir(() => gestos.excluir(squad)),
  ];
}

export function ArvoreDeSquads<T extends { slug: string; name: string }>({
  squads,
  selecionado,
  onAbrir,
  acoes,
}: {
  squads: readonly T[];
  /** O slug aceso. */
  selecionado?: string | null;
  onAbrir: (squad: T) => void;
  /** O ⋮ de cada linha; sem ele (quem só lê), a linha não tem menu. */
  acoes?: (squad: T) => ArtifactRowAction[];
}) {
  return (
    <ArtifactTree
      mode="navigate"
      size="xs"
      selectedId={selecionado ?? undefined}
      nodes={squads.map((s) => ({
        id: s.slug,
        name: nomeDoSquad(s),
        kind: "squad" as const,
        source: s,
        actions: acoes?.(s),
      }))}
      onActivate={(node) => onAbrir(node.source as T)}
    />
  );
}
