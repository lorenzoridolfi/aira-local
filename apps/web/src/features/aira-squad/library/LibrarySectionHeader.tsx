import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { SectionSearchButton } from "./SectionSearchButton";

/**
 * A linha de controles de uma seção da biblioteca: as abas à esquerda, a busca
 * e as ações na ponta direita, e a borda de baixo fechando o cabeçalho.
 *
 * Ela vem SEMPRE abaixo do título da página (o `PageHeader` que a tela monta),
 * nunca ao lado dele. As cinco seções montam esta mesma linha, e é o que faz o
 * teto do conteúdo cair no mesmo y em todas — ver `LibraryView`.
 *
 * `h-12` é a razão de o teto ser estável, e por isso é ALTURA e não padding:
 * a linha mede 48px tenha ela abas, busca, as duas ou nenhuma. Com a altura
 * saindo do conteúdo, Agentes (só abas, 31px) fechava 5px acima de
 * Dossiês/Métodos (só a lupa, 28px + respiro), e a lupa ainda empurrava tudo
 * mais 4px ao abrir o campo, que é `h-8`.
 *
 * `items-end` põe o sublinhado da aba ativa na borda de baixo — é a razão de o
 * `SectionTabs` não desenhar a própria (`border-b-0`). A busca e as ações se
 * descolam pelo `mb-2` da zona delas, que por ser margem não entra na altura.
 *
 * Vive fora do `LibraryView` porque tem DOIS chamadores desde 2026-09-05: a
 * biblioteca e as abas homônimas do compor (`/canvas/studio/squads/:slug`),
 * que trazem o mesmo explorer para dentro da rota de edição. Duas cópias
 * divergiriam no primeiro ajuste — é a mesma crítica que o
 * `.tasks/estudio-squads/delta-library.md` fez à casca duplicada do estúdio.
 */

/** A busca da seção. `null` na seção que não busca. */
export interface SectionSearch {
  /** Nome acessível do campo — não há label visível. */
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}

export function LibrarySectionHeader({
  search,
  actions,
  children,
  className,
}: {
  search?: SectionSearch | null;
  /** Ações na ponta direita (enviar, atualizar). `ml-auto`: a largura delas não
      desloca o que vem antes. */
  actions?: ReactNode;
  /** O que ocupa a zona da esquerda — a barra de abas da seção, onde houver. */
  children?: ReactNode;
  /** Ajuste de quem monta o cabeçalho fora de uma página de biblioteca: o
      diálogo de avatares tira a linha de baixo (`border-b-0`) e afasta a zona
      direita do X do modal (`pr-12`). A altura e o `items-end` não se
      negociam — são o que mantém o teto do conteúdo no mesmo y. */
  className?: string;
}) {
  return (
    <div className={cn("flex h-12 shrink-0 items-end gap-6 border-b border-border px-6", className)}>
      {children}
      <div className="mb-2 ml-auto flex shrink-0 items-center gap-2">
        {search && <SectionSearchButton {...search} />}
        {actions}
      </div>
    </div>
  );
}
