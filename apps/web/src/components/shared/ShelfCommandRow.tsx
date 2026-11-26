import { ArrowUpDown, Check, FolderPlus, Pencil, Upload } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { IconButton } from "@aira/ui/components/icon-button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { cn } from "@aira/ui/lib/utils";

/**
 * Linha de comando das colunas-árvore da biblioteca: enviar arquivo ocupando o
 * vão, e criar pasta como ícone na ponta direita.
 *
 * Existe porque Dossiês e Métodos têm a MESMA coluna de 260px e as MESMAS
 * ações; o que muda entre elas é só o que cada handler faz (em Métodos o
 * repertório vem do repositório do motor e as ações de escrita ainda recusam —
 * ver `.specs/features/studio-squads/pendencias-backend.md` §1). Duplicar a
 * linha faria a terceira cópia de markup nesta tela, que é o que o
 * `tree-icons.tsx` já resolveu para os ícones.
 *
 * Criar pasta é ícone e não texto: é o mesmo assunto do enviar (o que entra no
 * acervo e como ele se arruma), e o vão fica com o enviar. O nome vive no
 * tooltip do `IconButton`, que também é o `aria-label`.
 *
 * Ordenar saiu de MÉTODOS em 2026-09-18 (usuário): aquela coluna lista numa
 * ordem só e o botão disputava a ponta com o criar pasta. Segue OPCIONAL aqui
 * porque Dossiês/Conhecimento, no Plataform, ainda oferece a ordenação — passar
 * `sorts` acende o botão, omitir o apaga. Quando as duas telas convergirem, o
 * bloco inteiro sai.
 */

/** Uma opção do menu de ordenação. */
export interface ShelfSortOption<T extends string> {
  id: T;
  label: string;
}

/** Aparência dos ícones da linha: `size-3.5` (e não o `size-3` que o `icon-xs`
    traz) para casar com os ícones da árvore logo abaixo. */
const ICONE_DA_LINHA = "shrink-0 text-muted-foreground [&_svg]:size-3.5";

export function ShelfCommandRow<T extends string = string>({
  uploadLabel = "Enviar arquivo",
  onUpload,
  onNewFolder,
  newFolderLabel = "Nova pasta",
  editMode = false,
  onToggleEditMode,
  sorts,
  sort,
  onSort,
  className,
}: {
  /** Rótulo do botão tracejado. */
  uploadLabel?: string;
  /** Omitido, o "Enviar arquivo" sai da linha e os ícones ficam na ponta: é o
      caso de quem não cura o acervo (`canCurateLibrary`), para quem a tela não
      anuncia uma ação que o papel não tem. */
  onUpload?: () => void;
  /** Omitido, o "+" sai da linha — pela MESMA régua do `onUpload` acima, e pelo mesmo
      motivo: criar pasta também é escrita, e quem não cura o acervo não deveria ver o
      botão. Opcional desde o CRUD de dossiês; os outros dois shelves continuam
      passando-o sempre, e nada mudou para eles. */
  onNewFolder?: () => void;
  /** Rótulo/tooltip da ação de criar pasta (em Métodos a "pasta" é um modo). */
  newFolderLabel?: string;
  /** Seleção em lote ligada. Só faz sentido junto de `onToggleEditMode`. */
  editMode?: boolean;
  /** Omitido, o lápis não entra na linha — é o caso de quem não tem seleção em
      lote pra oferecer (Métodos: o repertório é read-only, e um lápis que só
      recusa é um botão a mais disputando espaço com os que agem). */
  onToggleEditMode?: () => void;
  /** As ordens oferecidas. Omitido, o botão de ordenar não entra na linha — é o
      caso de Métodos desde 18/09. Os três andam juntos. */
  sorts?: ReadonlyArray<ShelfSortOption<T>>;
  sort?: T;
  onSort?: (id: T) => void;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-0.5", !onUpload && "justify-end", className)}>
      {onUpload && (
        <Button
          variant="dashed"
          size="xs"
          className="min-w-0 flex-1 justify-center gap-1.5"
          onClick={onUpload}
        >
          <Upload className="size-3.5" />
          {uploadLabel}
        </Button>
      )}
      {onNewFolder && (
        <IconButton
          label={newFolderLabel}
          size="xs"
          className={ICONE_DA_LINHA}
          onClick={onNewFolder}
        >
          <FolderPlus />
        </IconButton>
      )}
      {sorts && sorts.length > 0 && onSort && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <IconButton label="Ordenar" size="xs" className={ICONE_DA_LINHA}>
              <ArrowUpDown />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {sorts.map((opcao) => (
              <DropdownMenuItem key={opcao.id} onSelect={() => onSort(opcao.id)}>
                {opcao.label}
                {opcao.id === sort && <Check className="ml-auto size-3.5" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {onToggleEditMode && (
        <IconButton
          label="Editar seleção"
          size="xs"
          /* Sobrescreve o `aria-pressed` que o `isActive` do IconButton daria: o
             realce do modo edição aqui é o `bg-accent/15` da linha, não o
             `variant="secondary"` que o `isActive` aplicaria. */
          aria-pressed={editMode}
          onClick={onToggleEditMode}
          className={cn(ICONE_DA_LINHA, editMode && "bg-accent/15 text-foreground")}
        >
          <Pencil />
        </IconButton>
      )}
    </div>
  );
}

/** A altura da linha tracejada das colunas: 36px, o respiro do `xs` dobrado (21/10).
    Quem desenha o mesmo tracejado fora da peça (o "Adicionar documento" do dossiê do
    cliente, gatilho de menu) usa a mesma constante. */
export const ALTURA_DA_LINHA_DE_COMANDO = "h-9";

/**
 * A linha de UMA ação das colunas da aba Cliente (24/09, veio do PC): no primeiro
 * nível se CRIA a entidade (o dossiê), e no segundo, dentro dela, se ENVIA o
 * arquivo. Mora ao lado da `ShelfCommandRow` porque Dossiês e Métodos daqui ainda
 * usam a linha com enviar, nova pasta e ordenar juntos; quando as telas
 * convergirem, fica uma só.
 */
export function ShelfActionRow({
  rotulo,
  onClick,
  icone = "criar",
  className,
}: {
  /** O rótulo do botão tracejado ("Criar dossiê", "Enviar arquivo"). */
  rotulo: string;
  onClick: () => void;
  /** `criar` (pasta com +) no primeiro nível, `enviar` (seta) no segundo. */
  icone?: "criar" | "enviar";
  className?: string;
}) {
  const Icone = icone === "enviar" ? Upload : FolderPlus;
  return (
    <div className={cn("flex items-center", className)}>
      <Button
        variant="dashed"
        size="xs"
        className={cn("min-w-0 flex-1 justify-center gap-1.5", ALTURA_DA_LINHA_DE_COMANDO)}
        onClick={onClick}
      >
        <Icone className="size-3.5" />
        {rotulo}
      </Button>
    </div>
  );
}
