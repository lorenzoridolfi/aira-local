import { cn } from "@/lib/utils";
import { Badge } from "@aira/ui/components/badge";
import { Progress } from "@aira/ui/components/progress";

/* ── Field ── */

export function Field({ label, value }: { label: string; value: string | number | null | undefined }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="py-1.5">
      <span className="text-tiny font-medium text-muted-foreground">{label}</span>
      <p className="text-sm text-foreground mt-0.5 whitespace-pre-wrap">{String(value)}</p>
    </div>
  );
}

/* ── OceanBar ── */

export function OceanBar({ label, value }: { label: string; value: number }) {
  const pct = Math.round((value || 0) * 100);
  return (
    <div className="flex items-center gap-3">
      <span className="text-tiny font-medium text-muted-foreground w-36 shrink-0">{label}</span>
      <Progress value={pct} className="flex-1" />
      <span className="text-xs font-semibold text-foreground/80 w-8 text-right">{pct}%</span>
    </div>
  );
}

/* ── TagGroup ── */

export function TagGroup({ label, items }: { label: string; items: string[] }) {
  if (!items || items.length === 0) return null;
  return (
    <div className="mb-3">
      <p className="text-tiny font-medium text-muted-foreground mb-1">{label}</p>
      <div className="flex flex-wrap gap-1.5 mt-1">
        {items.map((item, i) => (
          <Badge key={`${item}-${i}`} variant="default">{item}</Badge>
        ))}
      </div>
    </div>
  );
}

/* ── SectionIcon ── */

export function SectionIcon({ icon: Icon, color = "muted" }: { icon: React.ElementType; color?: string }) {
  const colorMap: Record<string, string> = {
    muted: "text-muted-foreground",
    primary: "text-primary",
    accent: "text-accent-foreground",
    success: "text-[var(--success)]",
    warning: "text-[var(--warning-foreground)]",
    info: "text-[var(--info)]",
  };
  const cls = colorMap[color] ?? colorMap.muted;
  return (
    <div className={cn("w-7 h-7 flex items-center justify-center shrink-0", cls)}>
      <Icon className="w-4 h-4" />
    </div>
  );
}
