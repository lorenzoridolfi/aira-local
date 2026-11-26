"use client";

import * as React from "react";
import { ChevronRight } from "lucide-react";

import { cn } from "../lib/utils";
import { Table, TableCell, TableRow } from "./table";

/**
 * TableList — tabela com colunas + row accordion (expansão por linha).
 *
 * Combina semântica nativa `<table>` (grade de colunas, alinhamento horizontal,
 * a11y de table) com pattern de accordion (chevron + detail row). Use quando
 * cada linha é uma entidade auto-contida que admite drill-in (vide MembersList
 * §3.4 do design doc de roles).
 *
 * Diferente de:
 *  - `<Table>` — primitivo cru sem expansão.
 *  - `<ItemList>`/`<ItemRow>` — accordion sem grade colunar (title + meta + subtitle empilhados).
 *
 * **API:** consumidor escreve `<TableHeader>`/`<TableBody>` normais; usa
 * `<TableListRow>` no lugar de `<TableRow>` quando quiser expansão. Passa
 * `columnCount` (excluindo a coluna automática de chevron) pra calcular o
 * colSpan do detail row.
 *
 * **Modo:** apenas 1 row aberta por vez (single). Controlled via `value` +
 * `onValueChange`, ou uncontrolled com `defaultValue`.
 */

interface TableListContextValue {
  expandedId: string | null;
  toggle: (id: string) => void;
  columnCount: number;
  expandable: boolean;
}

const TableListContext = React.createContext<TableListContextValue | null>(null);

function useTableListContext(): TableListContextValue {
  const ctx = React.useContext(TableListContext);
  if (!ctx) {
    throw new Error("<TableListRow> must be used inside <TableList>");
  }
  return ctx;
}

interface TableListProps extends Omit<React.ComponentProps<typeof Table>, "children"> {
  /** Número de colunas do consumer (excluindo a coluna de chevron). Usado pra colSpan do detail row. */
  columnCount: number;
  /** Initially expanded row value, ou null. Apenas pra uncontrolled. */
  defaultValue?: string | null;
  /** Controlled mode — quando provido, ignora estado interno. */
  value?: string | null;
  onValueChange?: (value: string | null) => void;
  /**
   * Quando false, a tabela inteira fica informativa: rows não expandem,
   * coluna do chevron some, role/tabIndex/aria-expanded não são aplicados.
   * Use pra read-only views (sem detail, sem drill-in). Default true.
   */
  expandable?: boolean;
  children?: React.ReactNode;
}

function TableList({
  columnCount,
  defaultValue = null,
  value,
  onValueChange,
  expandable = true,
  children,
  ...tableProps
}: TableListProps) {
  const [internalValue, setInternalValue] = React.useState<string | null>(defaultValue);
  const isControlled = value !== undefined;
  const expandedId = isControlled ? value : internalValue;

  const toggle = React.useCallback(
    (id: string) => {
      const next = expandedId === id ? null : id;
      if (!isControlled) setInternalValue(next);
      onValueChange?.(next);
    },
    [expandedId, isControlled, onValueChange],
  );

  const ctx = React.useMemo(
    () => ({ expandedId, toggle, columnCount, expandable }),
    [expandedId, toggle, columnCount, expandable],
  );

  return (
    <TableListContext.Provider value={ctx}>
      <Table data-slot="table-list" {...tableProps}>
        {children}
      </Table>
    </TableListContext.Provider>
  );
}

interface TableListRowProps
  extends Omit<React.ComponentProps<typeof TableRow>, "onClick"> {
  /** Identificador único da linha (controla expansão). */
  value: string;
  /** Conteúdo do bloco expandido (renderiza em `<tr>` com colSpan total). Omita pra row não-expansível. */
  detail?: React.ReactNode;
  /**
   * Quando true, a row não expande (toggle bloqueado, aria-disabled,
   * cursor-not-allowed). Elementos interativos internos (button, link,
   * menu) seguem funcionando — fica a cargo do consumidor decidir o que
   * disponibilizar pra um estado terminal (ex: "Reativar" pra um row
   * inativo).
   */
  disabled?: boolean;
}

function TableListRow({
  value,
  detail,
  children,
  className,
  disabled = false,
  ...props
}: TableListRowProps) {
  const ctx = useTableListContext();
  const isInteractive = ctx.expandable && !disabled;
  const expanded = isInteractive && ctx.expandedId === value;
  const detailId = `table-list-detail-${value}`;

  const handleClick = (e: React.MouseEvent<HTMLTableRowElement>) => {
    if (!isInteractive) return;
    // Não dispara expansão quando clique vem de elemento interativo interno
    // (button, link, input, etc) — esses tratam o evento sozinhos.
    const target = e.target as HTMLElement;
    if (target.closest('button, a, input, select, textarea, [data-no-row-toggle]')) {
      return;
    }
    ctx.toggle(value);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTableRowElement>) => {
    if (!isInteractive) return;
    // Só intercepta Enter/Space quando a row está focada — não quando um
    // child (botão de ação) está focado.
    if (e.currentTarget !== e.target) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      ctx.toggle(value);
    }
  };

  return (
    <>
      <TableRow
        data-slot="table-list-row"
        data-state={expanded ? "expanded" : "collapsed"}
        data-disabled={disabled || undefined}
        data-expandable={ctx.expandable || undefined}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
        role={ctx.expandable ? "button" : undefined}
        tabIndex={isInteractive ? 0 : -1}
        aria-expanded={ctx.expandable && !disabled ? expanded : undefined}
        aria-disabled={disabled || undefined}
        aria-controls={detail && isInteractive ? detailId : undefined}
        className={cn(
          "focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
          disabled
            ? "cursor-not-allowed"
            : ctx.expandable
              ? "cursor-pointer"
              : "cursor-default",
          className,
        )}
        {...props}
      >
        {ctx.expandable && (
          <TableCell className="w-8 p-2">
            <ChevronRight
              className={cn(
                "size-4 text-muted-foreground transition-transform duration-200",
                expanded && "rotate-90",
              )}
              aria-hidden
            />
          </TableCell>
        )}
        {children}
      </TableRow>
      {expanded && detail && (
        <tr
          id={detailId}
          data-slot="table-list-detail"
          data-state="expanded"
          className="bg-muted/20"
        >
          <td colSpan={ctx.columnCount + 1} className="p-0">
            <div className="px-4 py-3">{detail}</div>
          </td>
        </tr>
      )}
    </>
  );
}

export { TableList, TableListRow };
