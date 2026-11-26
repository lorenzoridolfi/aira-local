import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { useAuth } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";
import type { BlocoDoRoteiro } from "@/features/research/services/entrevistas-api";
import {
  fetchQuestionariosDePesquisas,
  type QuestionarioDePesquisa,
} from "@/features/research/services/questionarios-api";

type Estado =
  | { tipo: "carregando" }
  | { tipo: "erro" }
  | { tipo: "pronto"; lista: QuestionarioDePesquisa[] };

/** O que o setup precisa para abrir o questionário. */
export type QuestionarioReaproveitado = { blocos: BlocoDoRoteiro[] };

function contagem(blocos: BlocoDoRoteiro[]): string {
  const perguntas = blocos.reduce((n, b) => n + b.perguntas.length, 0);
  return `${blocos.length} ${blocos.length === 1 ? "bloco" : "blocos"} · ${perguntas} ${perguntas === 1 ? "pergunta" : "perguntas"}`;
}

/** "Rádio · 08/10/2026 · 2 blocos · 3 perguntas", sem as partes que faltarem. */
function detalhe(q: QuestionarioDePesquisa): string {
  const data = q.criado_em ? new Date(q.criado_em) : null;
  return [
    q.grupo?.label,
    data && !Number.isNaN(data.getTime()) ? data.toLocaleDateString("pt-BR") : null,
    contagem(q.blocos),
  ]
    .filter(Boolean)
    .join(" · ");
}

interface QuestionariosSalvosMenuProps {
  onUsar: (questionario: QuestionarioReaproveitado) => void;
  disabled?: boolean;
}

/**
 * Recupera, no passo Objetivo, o questionário de uma pesquisa que o cliente já
 * fez, no lugar de gerar um. A lista é buscada a cada abertura, para trazer a
 * pesquisa iniciada em outra aba.
 */
export function QuestionariosSalvosMenu({ onUsar, disabled = false }: QuestionariosSalvosMenuProps) {
  const { accessToken } = useAuth();
  const { currentTenantId } = useTenant();
  const [estado, setEstado] = useState<Estado>({ tipo: "carregando" });

  const carregar = () => {
    setEstado({ tipo: "carregando" });
    fetchQuestionariosDePesquisas(accessToken, currentTenantId)
      .then((lista) => setEstado({ tipo: "pronto", lista }))
      .catch(() => setEstado({ tipo: "erro" }));
  };

  const renderItens = () => {
    if (estado.tipo === "carregando") {
      return <DropdownMenuItem disabled>Carregando…</DropdownMenuItem>;
    }
    if (estado.tipo === "erro") {
      return (
        // Sem fechar o menu: tentar de novo é ficar nele.
        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault();
            carregar();
          }}
        >
          Não foi possível carregar. Tentar novamente
        </DropdownMenuItem>
      );
    }
    if (estado.lista.length === 0) {
      return (
        <p className="px-2 py-1.5 text-xs text-muted-foreground">
          Nenhuma pesquisa com questionário ainda.
        </p>
      );
    }
    return estado.lista.map((q) => (
      <DropdownMenuItem key={q.id} onSelect={() => onUsar(q)} className="flex-col items-start gap-0.5">
        <span className="truncate max-w-full">{q.nome || "Pesquisa sem nome"}</span>
        <span className="text-[11px] text-muted-foreground">{detalhe(q)}</span>
      </DropdownMenuItem>
    ));
  };

  return (
    <DropdownMenu onOpenChange={(open) => open && carregar()}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled}>
          Usar questionário salvo
          <ChevronDown className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent size="xs" align="end" className="w-72 max-h-80 overflow-y-auto">
        <DropdownMenuLabel className="text-[11px] font-medium text-muted-foreground">
          De outras pesquisas
        </DropdownMenuLabel>
        {renderItens()}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
