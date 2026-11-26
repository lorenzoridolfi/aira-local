import { useEffect, useState } from "react";
import { Check, History, LayoutTemplate, X } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { Input } from "@aira/ui/components/input";
import { cn } from "@/lib/utils";
import type { SquadSessionVersion } from "../lib/squad-engine";

/**
 * As partes do header da sessão (`/canvas/:sessionId`) que o `CanvasComJanela` monta
 * sobre a coluna do chat e, com o chat recolhido, leva à barra da janela: o nome
 * editável (`titulo`) e o histórico de versões (no `fim`, com o recolher do chat).
 * Vieram do `CanvasHeader`, que atravessava a tela, na fase 3 da spec
 * `2026-10-23-arquivos`; o que é da janela (abas, Baixar, X) mora em `JanelaDaSessao`.
 */

/* Os botões de ícone são a `icon-xs` (28px) de todo header do canvas, com o mesmo canto
   (23/10). O totem pede 44px de toque: até 23/10 o `min-h-11 min-w-11` esticava a caixa,
   e o hover desenhava 44px ao lado dos 28px das outras telas. Agora o alvo cresce por
   fora, num `after` invisível de 8px em volta, e a caixa fica `xs`. */
export const ALVO_DO_TOTEM = "relative after:absolute after:-inset-2";

/** O que cada versão da linhagem diz de si no menu: de onde veio e quando (CHT-13). */
export function metaDaVersao(versao: SquadSessionVersion): string {
  const quando = new Date(versao.criada_em);
  const data = Number.isNaN(quando.getTime())
    ? ""
    : quando.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
  const origem = !versao.derivacao
    ? "primeira execução"
    : versao.derivacao.tipo === "sintese"
      ? "só a síntese refeita"
      : `refeita a partir da fase ${versao.derivacao.desde_fase}`;
  const estado =
    versao.status === "done" ? "" : versao.status === "error" || versao.status === "interrupted" ? " · parou" : " · em andamento";
  return `${origem}${estado}${data ? ` · ${data}` : ""}`;
}

/** O nome da sessão, que se edita no lugar: Enter ou o check salvam, Escape ou o X
    descartam, e o nome apagado volta ao anterior sem avisar o pai. */
export function NomeDaSessao({ nome = "Nova sessão", onChange }: { nome?: string; onChange?: (nome: string) => void }) {
  const [editando, setEditando] = useState(false);
  const [valor, setValor] = useState(nome);

  // Ressincroniza quando o nome muda por fora (o título curado do entregável), exceto
  // enquanto a pessoa está editando.
  useEffect(() => {
    if (!editando) setValor(nome);
  }, [nome, editando]);

  const salvar = () => {
    if (valor.trim()) onChange?.(valor.trim());
    else setValor(nome);
    setEditando(false);
  };
  const cancelar = () => {
    setValor(nome);
    setEditando(false);
  };

  if (editando) {
    return (
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Input
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") salvar();
            if (e.key === "Escape") cancelar();
          }}
          className="h-6 min-w-0 flex-1 text-xs"
          autoFocus
        />
        <Button size="icon-xs" variant="ghost" aria-label="Salvar nome" onClick={salvar} className={cn("shrink-0", ALVO_DO_TOTEM)}>
          <Check />
        </Button>
        <Button size="icon-xs" variant="ghost" aria-label="Cancelar" onClick={cancelar} className={cn("shrink-0", ALVO_DO_TOTEM)}>
          <X />
        </Button>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditando(true)}
      className="min-w-0 max-w-full truncate rounded px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-accent/10"
      title={nome}
    >
      {nome}
    </button>
  );
}

/** O histórico de versões do entregável (CHT-13): as versões da linhagem, da mais nova à
    raiz; a atual leva o check, e clicar em outra abre a sessão dela. Sem a lista (motor
    anterior, ou a sessão ainda rodando) o menu mostra só esta. */
export function HistoricoDeVersoes({
  versoes,
  atualId,
  onAbrir,
}: {
  versoes?: SquadSessionVersion[] | null;
  atualId?: string | null;
  onAbrir?: (sessionId: string) => void;
}) {
  const lista = versoes && versoes.length > 0 ? [...versoes].sort((a, b) => b.versao - a.versao) : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-xs" aria-label="Histórico de versões" className={ALVO_DO_TOTEM}>
          <History />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" size="xs" className="w-60">
        <div className="px-2 py-1.5 text-[10px] font-medium tracking-wide text-muted-foreground/70">Histórico de versões</div>
        {lista ? (
          lista.map((v) => {
            const atual = v.session_id === atualId;
            return (
              <DropdownMenuItem
                key={v.session_id}
                onClick={() => {
                  if (!atual) onAbrir?.(v.session_id);
                }}
                className="items-start"
              >
                <LayoutTemplate className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-foreground">{`Versão ${v.versao}`}</span>
                  <span className="text-[10px] text-muted-foreground">{metaDaVersao(v)}</span>
                </div>
                {atual && <Check className="mt-0.5 ml-auto size-3.5 shrink-0 text-primary" />}
              </DropdownMenuItem>
            );
          })
        ) : (
          <DropdownMenuItem disabled className="items-start">
            <LayoutTemplate className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            {/* Sem a dica de pedir ajuste no chat: sem a linhagem de versões no motor, o
                ajuste não vira versão nova. */}
            <span className="truncate text-foreground">Só esta versão</span>
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
