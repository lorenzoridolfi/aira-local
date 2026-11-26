"use client";

import { Fragment, type ReactNode } from "react";

import { cn } from "../lib/utils";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "./table";

/**
 * DataTable — tabela responsiva data-driven (sem accordion). Mobile renderiza
 * cada row como card (slots opcionais title/meta/trailing); desktop renderiza
 * <Table> proper com colunas alinhadas.
 *
 * Diferente de:
 *  - `<TableList>` — tabela com row accordion (drill-in via detail row). Use
 *    quando cada row é entidade auto-contida com expansão (MembersList §3.4).
 *  - `<Table>` — primitivo cru. Use quando precisa de markup ad-hoc sem
 *    responsividade automática.
 *
 * **Slots mobile (mobileSlot na coluna):**
 *  - `title`     — texto principal (font-medium foreground)
 *  - `meta`      — texto secundário muted; múltiplos viram lista separada por "·"
 *  - `trailing`  — alinhado à direita (badge, ação)
 *  - sem slot    — oculto no mobile (visível só no desktop)
 *
 * Se nenhuma coluna definir mobileSlot, todas viram `meta` (empilhadas).
 */

export interface DataTableColumn<T> {
  /** Chave única (usada em key e tracking). */
  key: string;
  /** Cabeçalho da coluna (desktop only). */
  header: ReactNode;
  /** Conteúdo da célula. Recebe a row inteira. */
  cell: (row: T) => ReactNode;
  /**
   * Slot no layout mobile. Omita pra ocultar no mobile (mostra só no desktop).
   * Default behavior quando nenhuma coluna tem slot: tudo vira `meta`.
   */
  mobileSlot?: "title" | "meta" | "trailing";
  /** Classes extras no <th>/<td>. */
  className?: string;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  rows: T[];
  /** Função obrigatória pra extrair key estável de cada row. */
  rowKey: (row: T) => string;
  /** Conteúdo renderizado quando rows.length === 0. Default: nada. */
  empty?: ReactNode;
  className?: string;
}

function DataTable<T>({
  columns,
  rows,
  rowKey,
  empty,
  className,
}: DataTableProps<T>) {
  if (rows.length === 0) {
    return empty ? <>{empty}</> : null;
  }

  // Resolve slots: se nenhuma coluna tiver mobileSlot, todas viram meta.
  const hasExplicitSlots = columns.some((c) => c.mobileSlot);
  const titleCol = columns.find((c) => c.mobileSlot === "title");
  const trailingCol = columns.find((c) => c.mobileSlot === "trailing");
  const metaCols = hasExplicitSlots
    ? columns.filter((c) => c.mobileSlot === "meta")
    : columns;

  return (
    <div data-slot="data-table" className={className}>
      {/* Mobile: cards */}
      <ul className="md:hidden flex flex-col gap-2">
        {rows.map((row) => (
          <li
            key={rowKey(row)}
            className="flex items-start justify-between gap-3 border border-border rounded-lg p-3 bg-background"
          >
            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              {titleCol && (
                <span className="text-sm font-medium text-foreground truncate">
                  {titleCol.cell(row)}
                </span>
              )}
              {metaCols.length > 0 && (
                <span className="text-xs text-muted-foreground">
                  {metaCols.map((c, i) => (
                    <Fragment key={c.key}>
                      {i > 0 && " · "}
                      {c.cell(row)}
                    </Fragment>
                  ))}
                </span>
              )}
            </div>
            {trailingCol && <div className="shrink-0">{trailingCol.cell(row)}</div>}
          </li>
        ))}
      </ul>

      {/* Desktop: table */}
      <div className="hidden md:block border border-border rounded-lg overflow-hidden">
        <Table>
          <TableHeader className="bg-muted/30">
            <TableRow>
              {columns.map((c) => (
                <TableHead
                  key={c.key}
                  className={cn("font-medium text-muted-foreground", c.className)}
                >
                  {c.header}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={rowKey(row)}>
                {columns.map((c) => (
                  <TableCell key={c.key} className={c.className}>
                    {c.cell(row)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

export { DataTable };
