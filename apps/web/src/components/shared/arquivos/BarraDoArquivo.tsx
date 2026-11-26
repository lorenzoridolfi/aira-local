import { useState, type ReactNode } from "react";
import { Input } from "@aira/ui/components/input";
import { cn } from "@/lib/utils";

/** O que a barra diz do arquivo ao lado do nome: nada quando `neutro`. */
export interface EstadoDoArquivo {
  rotulo: string;
  tom: "neutro" | "andando" | "erro";
}

/**
 * A barra de 40px do arquivo aberto (camada B da spec `2026-10-23-arquivos`): com a
 * margem de 8px da janela, o fio de baixo dela é o fio do header do chat, de 48px, e o
 * nome tem o `text-xs` do nome da sessão. À esquerda o nome, sem o
 * ícone, que a árvore ao lado já mostra (desde 03/11), e que se renomeia ali quando
 * quem monta passa `onSalvarNome`, e o estado; `centro` no meio (o zoom das páginas);
 * à direita só as `acoes` que a tela passa (o alternador do texto, desde 05/11). Uma barra só, no lugar da nossa e da do
 * visualizador do navegador, que no `/client-context` vinham uma em cima da outra.
 */
export function BarraDoArquivo({
  nome,
  estado,
  renomeando = false,
  onFimDoRenomear,
  onSalvarNome,
  inicio,
  centro,
  acoes,
  fim,
  className,
}: {
  nome: string;
  estado?: EstadoDoArquivo;
  /** Antes do ícone: o botão que traz de volta a coluna recolhida, quando há uma. */
  inicio?: ReactNode;
  /** Depois das ações, atrás de um fio: o que é da janela ou da página, não do arquivo
      (o X que fecha a janela; com o chat recolhido, a engrenagem e o mostrar do header). */
  fim?: ReactNode;
  renomeando?: boolean;
  onFimDoRenomear?: () => void;
  onSalvarNome?: (nome: string) => Promise<void>;
  centro?: ReactNode;
  acoes?: ReactNode;
  /** O respiro à direita: `pr-12` quando o X da janela fica por cima da barra. */
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid h-10 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 border-b border-border pr-3 pl-4",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        {inicio}
        {renomeando && onSalvarNome ? (
          <NomeEmEdicao nome={nome} onFim={onFimDoRenomear ?? (() => {})} onSalvar={onSalvarNome} />
        ) : (
          <h2 className="min-w-0 truncate text-xs font-medium text-foreground">{nome}</h2>
        )}
        {estado && estado.tom !== "neutro" && (
          <span className={cn("shrink-0 text-xs", estado.tom === "erro" ? "text-destructive" : "text-muted-foreground")}>
            {estado.rotulo}
          </span>
        )}
      </div>

      <div className="flex items-center gap-0.5">{centro}</div>

      <div className="flex items-center justify-end gap-0.5">
        {acoes}
        {fim && (
          <>
            <span aria-hidden className="mx-1.5 h-4 w-px bg-border" />
            {fim}
          </>
        )}
      </div>
    </div>
  );
}

function NomeEmEdicao({
  nome: nomeAtual,
  onFim,
  onSalvar,
}: {
  nome: string;
  onFim: () => void;
  onSalvar: (nome: string) => Promise<void>;
}) {
  const [nome, setNome] = useState(nomeAtual);
  const [salvando, setSalvando] = useState(false);

  const salvar = async () => {
    if (!nome.trim() || nome.trim() === nomeAtual) {
      setNome(nomeAtual);
      onFim();
      return;
    }
    setSalvando(true);
    try {
      await onSalvar(nome);
      onFim();
    } catch {
      /* O toast já disse; o campo fica aberto para tentar de novo. */
    } finally {
      setSalvando(false);
    }
  };

  return (
    <Input
      aria-label="Nome do arquivo"
      value={nome}
      maxLength={255}
      autoFocus
      disabled={salvando}
      onChange={(e) => setNome(e.target.value)}
      onBlur={() => void salvar()}
      onKeyDown={(e) => {
        if (e.key === "Enter") void salvar();
        if (e.key === "Escape") {
          setNome(nomeAtual);
          onFim();
        }
      }}
      className="h-7 min-w-0 flex-1 text-xs"
    />
  );
}
