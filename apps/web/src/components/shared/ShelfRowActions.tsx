import type { ReactNode } from "react";
import { MoreVertical } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import type { ArtifactRowAction } from "@aira/ui/components/artifact-row";
import { cn } from "@aira/ui/lib/utils";

/**
 * Ponta direita de uma linha de LISTA: o metadado em repouso (pasta do
 * documento, modo do método), o ⋮ quando o ponteiro entra na linha.
 *
 * É o mesmo idiom que o `ArtifactRow` do DS já usa nas linhas de ÁRVORE — lá o
 * repouso é a contagem da pasta. Aqui ele é reimplementado (e não importado)
 * porque o `ArtifactRow` é a linha da árvore inteira: traz recuo por nível,
 * chevron de expandir e ícone `size-3`, que não é a linha da lista. O que se
 * repete é só este slot.
 *
 * Uma diferença de medida em relação ao original: lá o repouso é um número
 * dentro de um `size-7`, então trocar pelo ⋮ não mexe em nada. Aqui o repouso é
 * uma PALAVRA ("Regulação & compliance"), e o botão não pode herdar a largura
 * dela — um `size-7` esticado até a largura do texto pinta um retângulo de
 * fundo muito maior que o ícone no hover. Então: a CAIXA tem a largura do texto
 * (nada salta quando o texto some) e o BOTÃO é um `size-7` absoluto na ponta
 * dela, do tamanho do próprio ícone.
 *
 * O consumidor precisa marcar a linha com `group` — é o hover dela, e não o do
 * botão, que faz a troca (senão o ⋮ só apareceria em cima de si mesmo). O
 * `peer` cobre os outros dois estados em que o ⋮ tem de estar visível sem
 * hover: foco de teclado e menu aberto — nos dois o texto sai de cena.
 *
 * Sem `idle` não há o que trocar, e o truque do botão absoluto quebra: a caixa
 * fica com largura zero e o ⋮, invisível, transborda por cima do botão vizinho
 * (era o que cobria o Copiar e depois o Editar da pilha de Métodos, 18/09). Aí
 * o ⋮ é um botão comum, ao lado dos outros, e quem o contém decide quando ele
 * aparece (o cabeçalho do `CodeBlock` recolhível mostra as ações no hover).
 */
export function ShelfRowActions({
  idle,
  actions,
  className,
}: {
  /** O que a ponta mostra em repouso. */
  idle?: ReactNode;
  /** Itens do ⋮. Vazio = linha sem menu (ex.: dossiê do corpus, read-only) —
      a ponta some e sobra só o metadado. */
  actions: ArtifactRowAction[];
  className?: string;
}) {
  if (actions.length === 0) {
    return idle ? (
      <span
        className={cn(
          "flex h-7 shrink-0 items-center px-2 text-[11px] text-muted-foreground/70",
          className,
        )}
      >
        {idle}
      </span>
    ) : null;
  }
  const itens = (
    <DropdownMenuContent size="xs" align="end" className="w-44">
      {actions.map((action) => (
        <DropdownMenuItem
          key={action.id}
          onSelect={action.onSelect}
          variant={action.tone === "destructive" ? "destructive" : "default"}
        >
          {action.icon}
          {action.label}
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  );

  if (idle === null || idle === undefined) {
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-xs" aria-label="Mais opções" className={className}>
            <MoreVertical className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        {itens}
      </DropdownMenu>
    );
  }

  return (
    <span
      className={cn("relative flex h-7 shrink-0 items-center justify-end pr-1", className)}
    >
      {/* O botão vem ANTES do texto no DOM para o `peer-*` do texto alcançá-lo
          (o seletor de irmão do CSS só olha pra frente). Não muda o desenho:
          ele é absoluto. */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Mais opções"
            className={cn(
              "peer absolute right-0 z-10 flex size-7 items-center justify-center rounded-md",
              "text-muted-foreground outline-none hover:bg-accent/20 hover:text-foreground",
              // `opacity` (e não `hidden`) mantém o botão focável pelo Tab.
              "opacity-0 transition-opacity group-hover:opacity-100",
              "focus-visible:opacity-100 data-[state=open]:opacity-100",
            )}
          >
            <MoreVertical className="size-3.5" />
          </button>
        </DropdownMenuTrigger>
        {itens}
      </DropdownMenu>
      <span
        className={cn(
          // `pointer-events-none`: o texto é metadado, não alvo — e ele pinta
          // DEPOIS do botão absoluto, então sem isto ele engoliria o clique no
          // ⋮ que está embaixo dele.
          "pointer-events-none truncate pr-1 text-[11px] text-muted-foreground/70",
          "transition-opacity group-hover:opacity-0 peer-focus-visible:opacity-0",
          "peer-data-[state=open]:opacity-0",
        )}
      >
        {idle}
      </span>
    </span>
  );
}
