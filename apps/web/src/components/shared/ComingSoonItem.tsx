import { forwardRef, type ComponentProps, type ReactNode } from "react";
import { toast } from "sonner";
import { DropdownMenuItem } from "@aira/ui/components/dropdown-menu";
import { Badge } from "@aira/ui/components/badge";

interface ComingSoonItemProps
  extends Omit<ComponentProps<typeof DropdownMenuItem>, "onSelect"> {
  /** Nome da ação, usado na mensagem do toast. Ex: "Enviar a um espaço". */
  label: string;
  icon?: ReactNode;
}

export const ComingSoonItem = forwardRef<HTMLDivElement, ComingSoonItemProps>(
  ({ label, icon, className, ...props }, ref) => (
    <DropdownMenuItem
      ref={ref}
      {...props}
      className={className}
      onSelect={() => toast.info(`${label} ainda não está disponível.`)}
    >
      {icon}
      <span className="flex-1">{label}</span>
      <Badge
        variant="outline"
        className="ml-2 text-[10px] px-1.5 py-0 font-normal"
      >
        Em breve
      </Badge>
    </DropdownMenuItem>
  ),
);
ComingSoonItem.displayName = "ComingSoonItem";
