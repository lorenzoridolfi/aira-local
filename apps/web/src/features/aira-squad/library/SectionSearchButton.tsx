import { useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { IconButton } from "@aira/ui/components/icon-button";
import type { SectionSearch } from "./LibrarySectionHeader";

/**
 * A busca da linha de abas: em repouso é só a lupa, e o campo cresce ao clicar.
 *
 * Substituiu (2026-09-08) o campo permanente que morava na célula de 260px à
 * esquerda do cabeçalho. Aquela célula deixou de existir quando a navegação de
 * Agentes passou a ter ALTURA TOTAL — a coluna dela recolhe em rail e o
 * repertório vai e vem, então a célula ora sobrava ora faltava. Um campo de
 * largura fixa solto no meio da linha de abas disputaria atenção com elas sem
 * estar em uso, e por isso ele se anuncia com um glifo só.
 *
 * Fecha ao perder o foco APENAS com o campo vazio. Com filtro ativo ele fica: a
 * lista continua filtrada, e a lupa sozinha não diz por quê — sumir com o termo
 * é sumir com a explicação do que está na tela. Pelo mesmo motivo já nasce
 * aberto quando chega com valor.
 */
export function SectionSearchButton({ label, placeholder, value, onChange }: SectionSearch) {
  const [aberto, setAberto] = useState(() => value !== "");
  const campo = useRef<HTMLInputElement>(null);

  /* Foco no ato de abrir: abrir e ainda ter de clicar dentro seriam dois gestos
     para uma intenção só. */
  useEffect(() => {
    if (aberto) campo.current?.focus();
  }, [aberto]);

  if (!aberto) {
    return (
      <IconButton label="Buscar" variant="ghost" size="xs" onClick={() => setAberto(true)}>
        <Search className="size-3.5" />
      </IconButton>
    );
  }

  return (
    /* A anatomia do `CommandInput` do DS: lupa, campo sem caixa, e o fundo do
       hover como único limite. Um `Input` com borda ao lado das abas viraria
       uma segunda caixa na mesma linha. */
    /* 440px: o DOBRO dos 220 com que ele nasceu (2026-09-09). A largura de
       repouso é a lupa, então o campo aberto não disputa espaço com nada — e a
       220 o termo digitado sumia pela esquerda em qualquer busca por papel
       ("Especialista em transformação"), que é metade do que o placeholder
       promete. Aberto ele é o controle em uso da linha, e cabe mostrar inteiro
       o que filtra a lista. */
    <label className="group flex h-8 w-[440px] max-w-full cursor-text items-center gap-1.5 rounded-md px-2 transition-colors hover:bg-accent/10 focus-within:bg-accent/10">
      <Search className="size-3.5 shrink-0 text-muted-foreground transition-colors group-focus-within:text-foreground" />
      <input
        ref={campo}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => {
          if (value === "") setAberto(false);
        }}
        /* Escape fecha, como em qualquer campo que se abre por cima de outra
           coisa. Só com ele vazio: com filtro ativo, Escape apagaria a pista do
           que está filtrando a lista. */
        onKeyDown={(e) => {
          if (e.key === "Escape" && value === "") setAberto(false);
        }}
        className="h-full min-w-0 flex-1 bg-transparent text-caption text-foreground outline-hidden placeholder:text-caption placeholder:text-muted-foreground/70"
      />
    </label>
  );
}
