import { cn } from "@/lib/utils";
import mjvLogo from "@/assets/mjv-logo.svg";
import { WORKSPACE_ICONS } from "./workspace-icons";

const ICON_SIZES = {
  sm: "size-5",
  md: "size-6",
  lg: "size-7",
} as const;

interface WorkspaceIconProps {
  icon?: string;
  color: string;
  size?: keyof typeof ICON_SIZES;
  className?: string;
}

export function WorkspaceIcon({ icon = "Box", color, size = "md", className }: WorkspaceIconProps) {
  if (icon === "MjvLogo") {
    return (
      <img
        src={mjvLogo}
        alt="MJV"
        className={cn(ICON_SIZES[size], "object-contain shrink-0", className)}
      />
    );
  }

  const IconComponent = WORKSPACE_ICONS[icon];

  if (!IconComponent) {
    return (
      <span className={cn("text-base", className)} style={{ color }}>
        {icon}
      </span>
    );
  }

  return (
    <IconComponent
      className={cn(ICON_SIZES[size], "fill-none shrink-0", className)}
      strokeWidth={1.5}
      style={{ color }}
    />
  );
}
