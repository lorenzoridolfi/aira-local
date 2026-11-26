interface CapacityBarProps {
  totalSources: number;
  capacity?: number;
}

export function CapacityBar({ totalSources, capacity = 20 }: CapacityBarProps) {
  const pct = Math.min(100, Math.round((totalSources / capacity) * 100));
  return (
    <div className="space-y-1.5">
      <div className="h-1.5 w-full bg-muted rounded-full overflow-hidden">
        <div
          className="h-full bg-primary rounded-full transition-all"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span>{pct}% da capacidade utilizada</span>
        {totalSources > 0 && (
          <span className="flex items-center gap-1">
            {/* Sem espaço entre o dot e o texto: o respiro vem do `gap-1` do
                flex. Manter na mesma linha torna isso explícito. */}
            <span className="size-1.5 rounded-full bg-success" />Indexado
          </span>
        )}
      </div>
    </div>
  );
}
