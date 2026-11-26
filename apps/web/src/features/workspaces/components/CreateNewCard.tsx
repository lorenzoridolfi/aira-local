import { Plus } from "lucide-react";
import { Card } from "@aira/ui/components/card";
import { cn } from "@/lib/utils";
import { useState } from "react";

interface CreateNewCardProps {
  onOpen: () => void;
  className?: string;
  /** Quando true, fica não-interativo com aparência muted. Use junto com tooltip externo pra explicar o motivo. */
  disabled?: boolean;
}

export function CreateNewCard({ onOpen, className, disabled = false }: CreateNewCardProps) {
  const [isHovered, setIsHovered] = useState(false);

  return (
    <Card
      onClick={disabled ? undefined : onOpen}
      onMouseEnter={() => !disabled && setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      tabIndex={disabled ? -1 : 0}
      role="button"
      aria-disabled={disabled}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === "Enter" || e.key === " ") onOpen();
      }}
      className={cn(
        "flex flex-col items-center justify-center h-full p-4 transition-all duration-300 border-2 border-dashed shadow-none outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 gap-0.5",
        disabled
          ? "border-border/40 bg-transparent text-muted-foreground/50 cursor-not-allowed"
          : "cursor-pointer",
        !disabled && isHovered
          ? "border-primary bg-primary/10 text-primary"
          : !disabled && "border-border bg-transparent text-muted-foreground",
        className
      )}
    >
      <Plus className="size-8 mb-1" />
      <span className="font-medium text-sm">Criar novo</span>
    </Card>
  );
}
