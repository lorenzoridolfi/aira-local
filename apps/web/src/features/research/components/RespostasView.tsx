import { useState, useMemo, useCallback, useEffect } from "react";
import { Badge } from "@aira/ui/components/badge";
import { Avatar, AvatarImage, AvatarFallback } from "@aira/ui/components/avatar";
import { Heading } from "@aira/ui/components/heading";
import type { EntrevistaResultado, PersonaProfile } from "@/features/users/types";
import { generateAvatar } from "@/lib/avatar";
import { PersonaCoreDataAccordions } from "@/components/shared/PersonaCoreDataAccordions";

/**
 * Respostas View (single persona — flat, no accordions).
 */
export function RespostasView({
  data,
  user,
  userIndex,
  scrollRef,
}: {
  data: EntrevistaResultado;
  user: PersonaProfile;
  /** Posição da persona dentro do cluster ativo (activeUsers). Usado como
   *  fallback determinístico quando o match por nome falha (mocks de
   *  entrevista podem ter nomes divergentes dos mocks de persona). */
  userIndex: number;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  // Match preferencial por primeiro nome (entrevistas legacy alinhadas com
  // persona). Fallback: índice dentro do cluster com modulo pra cobrir o
  // caso de activeUsers.length > data.personas.length. Último recurso:
  // primeira persona da entrevista — garante render mesmo com dados
  // desalinhados (melhor mostrar algo desalinhado do que tela vazia).
  const persona = data.personas.find((p) => p.nome.split(" ")[0] === user.nome.split(" ")[0])
    ?? (data.personas.length > 0 && userIndex >= 0
      ? data.personas[userIndex % data.personas.length]
      : undefined)
    ?? data.personas[0];

  // Ordem canônica dos blocos — a mesma da aba Síntese (data.blocos). Filtra
  // apenas os blocos que a persona respondeu; blocos presentes nas respostas
  // mas ausentes de data.blocos vão ao final (defensivo p/ dados reais, onde
  // blocos e respostas são preenchidos independentemente pelo backend e podem
  // divergir de ordem).
  const blocos = useMemo(() => {
    if (!persona) return [];
    const respondidos = new Set(persona.respostas.map((r) => r.bloco));
    const ordenados = data.blocos
      .map((b) => b.titulo)
      .filter((titulo) => respondidos.has(titulo));
    const extras = [...respondidos].filter((titulo) => !ordenados.includes(titulo));
    return [...ordenados, ...extras];
  }, [persona, data.blocos]);

  const [activeBloco, setActiveBloco] = useState<string | null>(blocos[0] ?? null);

  // Re-sync activeBloco when persona changes
  useEffect(() => {
    setActiveBloco(blocos[0] ?? null);
  }, [persona, blocos]);

  const handleTabClick = useCallback((bloco: string) => {
    setActiveBloco(bloco);
    const id = `bloco-respostas-${bloco.replaceAll(/\s+/g, "-").toLowerCase()}`;
    const el = document.getElementById(id);
    // Usa a ref do ScrollArea principal (o sidebar tem outro viewport com
    // o mesmo data-attr, por isso não dá pra usar querySelector global).
    const viewport = scrollRef.current?.querySelector<HTMLElement>(
      "[data-radix-scroll-area-viewport]",
    );
    if (el && viewport) {
      const offsetInViewport =
        el.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
      // -56 ≈ altura da barra sticky de tabs + respiro visual
      viewport.scrollTo({
        top: viewport.scrollTop + offsetInViewport - 56,
        behavior: "smooth",
      });
    }
  }, [scrollRef]);

  if (!persona) return null;

  return (
    <div className="flex flex-col gap-6">
      {/* ── Avatar header ── */}
      <div className="flex items-center gap-4">
        <Avatar className="h-12 w-12 bg-accent/10 ring-2 ring-border">
          <AvatarImage
            src={generateAvatar({ seed: user.nome, sexo: user.sexo as "Feminino" | "Masculino", idade: user.idade })}
            alt={user.nome}
          />
          <AvatarFallback>{user.nome.split(" ").map((n) => n[0]).slice(0, 2).join("")}</AvatarFallback>
        </Avatar>
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[18px] font-semibold leading-tight tracking-[-0.02em] text-foreground">{user.nome}</h2>
          <p className="text-sm text-muted-foreground">{user.profissao} · {user.idade} anos</p>
        </div>
      </div>

      {/* ── Dados da ficha: Comportamentais / Demográficos / Firmográficos (B2B) ──
            Substituem as antigas badges demográficas. Firmográficos só quando
            a persona é B2B (user.b2b presente). */}
      <PersonaCoreDataAccordions user={user} />

      {/* ── Tabs de blocos (âncoras) ── */}
      <div className="flex-1 flex flex-wrap items-center gap-1.5 min-w-0 sticky top-0 z-10 bg-background/95 backdrop-blur-sm py-2 -my-2 border-b border-border">
        {blocos.map((bloco) => {
          const count = persona.respostas.filter((r) => r.bloco === bloco).length;
          const active = activeBloco === bloco;
          return (
            <button
              key={bloco}
              type="button"
              aria-pressed={active}
              onClick={() => handleTabClick(bloco)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${
                active
                  ? "border-primary/50 bg-primary/10 text-foreground"
                  : "border-border bg-card text-muted-foreground hover:border-accent/40 hover:bg-accent/10 hover:text-foreground"
              }`}
            >
              <span>{bloco}</span>
              <Badge
                variant="secondary"
                className={`text-[10px] tabular-nums px-1.5 py-0 h-4 ${
                  active ? "bg-primary/20 text-foreground" : ""
                }`}
              >
                {count}
              </Badge>
            </button>
          );
        })}
      </div>

      {/* ── Respostas: um card por bloco ── */}
      <div className="flex flex-col gap-4">
        {blocos.map((bloco) => {
          const respostas = persona.respostas.filter((r) => r.bloco === bloco);
          const id = `bloco-respostas-${bloco.replaceAll(/\s+/g, "-").toLowerCase()}`;
          return (
            <div
              key={bloco}
              id={id}
              className="bg-card rounded-lg border px-5 py-4 flex flex-col gap-4 scroll-mt-4"
            >
              <div className="flex items-center justify-between">
                <Heading variant="h6" as="h3">{bloco}</Heading>
                <Badge variant="secondary" className="text-[10px] tabular-nums px-1.5 py-0 h-4">
                  {respostas.length}
                </Badge>
              </div>
              <div className="flex flex-col divide-y divide-border/60">
                {respostas.map((r) => (
                  <div key={r.pergunta} className="py-3 first:pt-0 last:pb-0 flex flex-col gap-1.5">
                    <p className="text-xs text-muted-foreground italic">{r.pergunta}</p>
                    <p className="text-sm text-foreground leading-relaxed">{r.resposta}</p>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
