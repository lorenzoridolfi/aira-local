import { Badge } from "@aira/ui/components/badge";
import { Card } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import { cn } from "@/lib/utils";
import { avatarSrcByName } from "../lib/expert-avatar";
import { DETAIL_MAX_WIDTH } from "../lib/catalog-card";
import { OrchestratorMark } from "../studio/compose/page/Faces";
import { CrownBadge } from "./CrownBadge";

/**
 * O orquestrador do squad aberto, como a aba Agentes do Studio o mostra (spec
 * `studio-orquestrador-na-aba-agentes`, 20/10).
 *
 * Ele não é agente do acervo: no banco é só o título do squad
 * (`squad_version.orchestrator_title`), sem persona, métodos nem ficha, e por isso
 * `GET /squad/v1/participants` não o traz. Quem o monta é o compor, a partir do squad
 * em edição; o explorer só o desenha. O título se edita na Mesa (aba Workflows).
 */
export interface OrquestradorDoSquad {
  titulo: string;
}

const semAcento = (texto: string) =>
  texto.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** A busca da aba casa com o título sem diferenciar acento nem caixa (ORQ-02). */
export function orquestradorCasaComBusca(titulo: string, busca: string): boolean {
  const termo = semAcento(busca.trim());
  return !termo || semAcento(titulo).includes(termo);
}

/** O rosto do orquestrador: a arte dele quando o título é um dos conhecidos, senão o
    anel duplo da Mesa. A coroa é a mesma da Mesa e da prateleira. */
export function OrchestratorFace({ titulo, size }: { titulo: string; size: "sm" | "lg" }) {
  const src = avatarSrcByName(titulo);
  const caixa = size === "lg" ? "size-14" : "size-10";
  return (
    <span className={cn("relative flex shrink-0", caixa)}>
      {src ? (
        <img src={src} alt="" className={cn("rounded-full bg-muted object-cover", caixa)} />
      ) : (
        <OrchestratorMark size="md" className={caixa} />
      )}
      <CrownBadge aria-hidden className="absolute -right-0.5 -top-0.5" />
    </span>
  );
}

/** O resumo que o clique no orquestrador abre (ORQ-03): quem ele é. Só leitura — o
    título se edita na Mesa, e não há um segundo lugar de edição. */
export function OrchestratorPreview({ orquestrador }: { orquestrador: OrquestradorDoSquad }) {
  return (
    <Card
      className={cn("flex w-full flex-col gap-6 rounded-2xl border-border/50 p-6", DETAIL_MAX_WIDTH)}
    >
      <div className="flex items-center gap-4">
        <OrchestratorFace titulo={orquestrador.titulo} size="lg" />
        <div className="min-w-0 flex-1">
          <Heading variant="h5" as="h2" className="truncate">
            {orquestrador.titulo}
          </Heading>
          <p className="text-sm text-muted-foreground">Orquestrador deste squad</p>
        </div>
        <Badge variant="custom" tone="amber" className="h-5 px-2 py-0 text-tiny font-medium">
          Orquestrador
        </Badge>
      </div>
      <p className="text-sm text-foreground/80">
        Conduz as fases da sessão, distribui o trabalho entre os agentes e consolida o
        entregável. Não ocupa assento na Mesa e não faz parte do acervo de agentes.
      </p>
    </Card>
  );
}
