import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@aira/ui/components/dialog";
import { Input } from "@aira/ui/components/input";

/** Um método como a ficha do agente precisa dele: endereço, nome e o que faz. */
export interface AgentMethodOption {
  slug: string;
  name: string;
  description: string;
}

/** Como o catálogo chegou — a mesma forma que `useStudioMethods` devolve. */
export interface EstadoDoCatalogo {
  loading: boolean;
  error: string | null;
}

/**
 * Adicionar um método ao repertório do agente — SÓ escolher, nunca cadastrar.
 *
 * A lista é a dos métodos cadastrados: o repertório é um vínculo para um card que existe
 * em `library/methods`, e digitar um nome solto aqui criaria um vínculo pendurado em nada
 * — o mesmo motivo pelo qual a mesa escolhe agente pelo `PickAgentDialog` em vez de por
 * campo livre.
 *
 * ── Cadastrar saiu daqui (D-3 / ASM-14) ──────────────────────────────────────
 * Até a T18 este diálogo tinha três passos: escolher, cadastrar e um aviso de que o
 * método novo era da BIBLIOTECA e não do agente. O cadastro gravava no reducer
 * (`method/create`), que é sessão de navegador — o método aparecia no repertório, sumia
 * no F5, e o card prometido em `library/methods` nunca existia. A aba Métodos é quem
 * cadastra, e ela ganha rota na spec `studio-metodos-crud`. Um gesto que promete
 * biblioteca e entrega aba é pior do que gesto nenhum.
 */
export function PickMethodDialog({
  aberto,
  disponiveis,
  catalogoVazio = false,
  carregando = false,
  erro = null,
  onPick,
  onClose,
}: {
  aberto: boolean;
  /** Cadastrados que ainda NÃO estão no repertório — quem já entrou não volta. */
  disponiveis: readonly AgentMethodOption[];
  /** O catálogo INTEIRO veio vazio — não há método cadastrado, e não "todos já entraram". */
  catalogoVazio?: boolean;
  /** O catálogo ainda está chegando. */
  carregando?: boolean;
  /** O catálogo não veio. Sem isto, a falha se passaria por lista vazia. */
  erro?: string | null;
  onPick: (slug: string) => void;
  onClose: () => void;
}) {
  const [busca, setBusca] = useState("");

  /* Cada abertura começa do zero: o diálogo é o mesmo componente para todos os
     agentes, e a busca de um agente reaparecendo na ficha do próximo recortaria
     uma lista que ninguém pediu para recortar. */
  useEffect(() => {
    if (!aberto) return;
    setBusca("");
  }, [aberto]);

  const filtrados = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    if (!termo) return disponiveis;
    return disponiveis.filter(
      (m) =>
        m.name.toLowerCase().includes(termo) ||
        m.slug.toLowerCase().includes(termo) ||
        m.description.toLowerCase().includes(termo),
    );
  }, [busca, disponiveis]);

  return (
    <Dialog open={aberto} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Adicionar método</DialogTitle>
          <DialogDescription>
            A lista é a dos métodos cadastrados na biblioteca.
          </DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Buscar método"
            placeholder="Ex: brainstorming, matriz de risco"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="h-8 pl-8 text-small"
          />
        </div>
        <div className="max-h-80 overflow-y-auto rounded-lg border border-border">
          {filtrados.length === 0 ? (
            <p
              role={erro ? "alert" : undefined}
              className="px-3 py-6 text-center text-small text-muted-foreground"
            >
              {vazio({ erro, carregando, catalogoVazio, nadaDisponivel: disponiveis.length === 0 })}
            </p>
          ) : (
            <ul>
              {filtrados.map((m) => (
                <li key={m.slug} className="border-b border-border last:border-0">
                  <button
                    type="button"
                    onClick={() => onPick(m.slug)}
                    className="flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left hover:bg-accent/10 focus-visible:bg-accent/10 focus-visible:outline-none"
                  >
                    <span className="text-small text-foreground">{m.name}</span>
                    {m.description && (
                      <span className="line-clamp-2 text-caption text-muted-foreground">
                        {m.description}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Cancelar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* A frase da lista vazia. A ordem importa: erro e carregamento vêm antes porque, nos dois,
   `disponiveis` também chega vazio — e dizer "todos já estão no repertório" a quem não
   recebeu a lista foi exatamente o engano que motivou esta função. */
function vazio({
  erro,
  carregando,
  catalogoVazio,
  nadaDisponivel,
}: {
  erro: string | null;
  carregando: boolean;
  catalogoVazio: boolean;
  nadaDisponivel: boolean;
}): string {
  if (erro) return `Não foi possível carregar os métodos. ${erro}`;
  if (carregando) return "Carregando métodos…";
  if (catalogoVazio) return "Nenhum método cadastrado. Cadastre-o na aba Métodos.";
  if (nadaDisponivel) return "Todos os métodos da biblioteca já estão no repertório.";
  return "Nenhum método com esse nome. Cadastre-o na aba Métodos.";
}
