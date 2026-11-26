import { Link } from "react-router";
import { Button } from "@aira/ui/components/button";
import { studioPath } from "./studio-routes";

/**
 * Slug que não existe no store — URL colada de outro ambiente, ou rascunho de
 * outra aba (o store é em memória; rascunho não sobrevive ao F5 até a rota de
 * escrita existir). Diz o que houve e devolve à estante — nunca um redirect
 * mudo, que faria o rascunho "sumir" sem explicação.
 */
export function StudioNotFound({ kind }: { kind: "squad" | "agent" }) {
  const noun = kind === "squad" ? "squad" : "agente";
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-3 p-6">
      <p className="text-sm text-muted-foreground">
        Este {noun} não está na biblioteca · rascunhos vivem só nesta aba até a
        publicação existir no motor.
      </p>
      <Button asChild variant="outline" size="sm">
        {/* `/canvas/library/agents` não é rota: o agente volta à aba Agentes do Studio. */}
        <Link to={kind === "squad" ? "/canvas/library/squads" : studioPath(null, "agents")}>
          Voltar à biblioteca
        </Link>
      </Button>
    </div>
  );
}
