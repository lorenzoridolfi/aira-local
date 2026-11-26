interface BlocoRespostaSintese {
  pergunta: string;
  sintese: string;
}

interface BlocoRespostasPanelProps {
  perguntas: BlocoRespostaSintese[];
}

export function BlocoRespostasPanel({ perguntas }: BlocoRespostasPanelProps) {
  if (perguntas.length === 0) return null;

  return (
    <div className="mt-4 flex flex-col gap-5 rounded-md bg-muted/30 px-4 py-4 animate-in fade-in slide-in-from-top-1 duration-200">
      {perguntas.map((item) => (
        <div key={item.pergunta} className="flex flex-col gap-2">
          <p className="text-xs italic text-muted-foreground leading-relaxed">{item.pergunta}</p>
          <p className="text-sm text-foreground/90 leading-relaxed whitespace-pre-line">{item.sintese}</p>
        </div>
      ))}
    </div>
  );
}
