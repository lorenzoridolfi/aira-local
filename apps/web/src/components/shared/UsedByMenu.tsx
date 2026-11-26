import { useState, type ReactNode } from "react";
import { Button } from "@aira/ui/components/button";
import { Chip } from "@aira/ui/components/chip";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@aira/ui/components/hover-card";

/**
 * Os vínculos reversos de um item da biblioteca, em um botão só: ícone da
 * entidade + a contagem, e o cartão ao passar o mouse (ou focar).
 *
 * Era uma fileira de chips. Um dossiê usado por cinco squads virava três linhas
 * de pílulas entre o título e o conteúdo, empurrando o documento para baixo — e
 * a informação ("três") cabia num número. O botão diz quantos em repouso; o
 * cartão diz por extenso ("3 squads usam") e lista os nomes em chips, a pedido
 * (usuário, 16/09: o número no botão, a frase e os chips no cartão).
 *
 * Informativo de propósito: os chips não navegam. O que existe aqui é o NOME do
 * squad/agente (`usedBy` devolve rótulos, não slugs) — abrir a ficha de cada um
 * pede um id no vínculo, o que é mudança de contrato, não de tela.
 */
export function UsedByMenu({
  items,
  icon,
  label,
  noun,
}: {
  /** Nomes vinculados. Sem nenhum, o botão não existe. */
  items: readonly string[];
  /** Ícone da entidade listada — o mesmo da seção dela na biblioteca. */
  icon: ReactNode;
  /** Nome acessível do botão, que só mostra o número: diz o que a contagem
      conta ("Squads que usam este agente"). */
  label: string;
  /** A entidade contada, no singular ("squad", "agente"): o cartão abre com
      "1 squad usa" ou "3 squads usam". */
  noun: string;
}) {
  /* Controlado para o clique também abrir: o cartão abria só ao passar o mouse ou ao
     focar, e no toque não abria. */
  const [aberto, setAberto] = useState(false);
  if (items.length === 0) return null;
  const n = items.length;
  const frase = n === 1 ? `1 ${noun} usa` : `${n} ${noun}s usam`;

  return (
    <HoverCard open={aberto} onOpenChange={setAberto} openDelay={150} closeDelay={100}>
      <HoverCardTrigger asChild>
        <Button
          variant="ghost"
          size="xs"
          aria-label={label}
          aria-expanded={aberto}
          onClick={() => setAberto(true)}
          className="gap-1.5 px-1.5 text-muted-foreground"
        >
          {icon}
          <span className="tabular-nums">{n}</span>
        </Button>
      </HoverCardTrigger>
      <HoverCardContent align="end" className="flex w-auto max-w-80 flex-col gap-2 p-3">
        <p className="text-caption font-medium text-foreground">{frase}</p>
        <div className="flex flex-wrap gap-1">
          {items.map((nome) => (
            /* Neutro (20/10): o contorno pesava com 25 nomes no cartão. */
            <Chip key={nome} variant="muted" size="xs">
              {nome}
            </Chip>
          ))}
        </div>
      </HoverCardContent>
    </HoverCard>
  );
}
