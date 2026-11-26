"use client";

import { Toaster as Sonner, type ToasterProps } from "sonner";

/**
 * Aira Toaster — wrapper around Sonner with semantic token colors.
 *
 * Usage:
 *   <Toaster theme={isDarkMode ? "dark" : "light"} size="default" />
 *
 * Size global: prop `size` aplica em todos os toasts.
 * Size per-call: spread `toastSizeProps(size)` no segundo argumento de toast():
 *   toast.success("Salvo", toastSizeProps("xs"));
 */

export type ToastSize = "xs" | "default" | "md";

/**
 * Classes de tamanho por toast. Uso seletor de atributo
 * (`[&[data-sonner-toast]]`) para ganhar especificidade sobre as classes
 * globais do Toaster e prevalecer mesmo que ambas usem `!important`.
 */
const TOAST_SIZE_CLASSES: Record<ToastSize, { toast: string; title: string; description: string }> = {
  xs: {
    toast:
      "[&[data-sonner-toast]]:!p-2.5 [&[data-sonner-toast]]:!gap-2 " +
      "[&[data-sonner-toast]]:!rounded-md " +
      "[&>[data-icon]]:!size-3.5",
    title: "!text-xs !leading-tight",
    description: "!text-xs !leading-snug",
  },
  default: {
    toast:
      "[&[data-sonner-toast]]:!p-4 [&[data-sonner-toast]]:!gap-3 " +
      "[&>[data-icon]]:!size-4",
    title: "!text-sm !leading-snug",
    description: "!text-sm !leading-relaxed",
  },
  md: {
    toast:
      "[&[data-sonner-toast]]:!p-5 [&[data-sonner-toast]]:!gap-4 " +
      "[&>[data-icon]]:!size-5",
    title: "!text-base !leading-snug",
    description: "!text-sm !leading-relaxed",
  },
};

/**
 * Helper para passar tamanho em `toast()` per-call.
 *
 * @example
 *   toast.error("Falha ao salvar", toastSizeProps("xs"))
 */
export function toastSizeProps(size: ToastSize) {
  const s = TOAST_SIZE_CLASSES[size];
  return {
    classNames: {
      toast: s.toast,
      title: s.title,
      description: s.description,
    },
  };
}

interface AiraToasterProps extends ToasterProps {
  /** Tamanho global aplicado a todos os toasts. Default: "default". */
  size?: ToastSize;
}

function Toaster({
  theme = "light",
  position = "top-center",
  visibleToasts = 1,
  gap = 8,
  duration = 4000,
  size = "default",
  ...props
}: AiraToasterProps) {
  const s = TOAST_SIZE_CLASSES[size];
  return (
    <Sonner
      data-slot="toaster"
      theme={theme}
      position={position}
      visibleToasts={visibleToasts}
      gap={gap}
      duration={duration}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            "group toast !rounded-lg !shadow-lg !items-start " +
            s.toast +
            " [&>[data-icon]]:shrink-0 [&>[data-icon]]:mt-0.5 [&>[data-content]]:flex-1 [&>[data-content]]:min-w-0",
          title: "!font-medium " + s.title,
          description: s.description + " !opacity-80",
          actionButton:
            "!mt-2 !ml-0 !w-fit !bg-primary !text-primary-foreground !rounded-md !text-sm !font-medium !h-8 !px-3",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground",
          success:
            "!bg-[color-mix(in_oklab,var(--success)_10%,var(--background))] !text-success !border-success/25 [&_svg]:!text-success [&_[data-title]]:!text-success [&_[data-description]]:!text-success dark:!bg-[color-mix(in_oklab,var(--success)_18%,var(--background))] dark:!border-success/35",
          error:
            "!bg-[color-mix(in_oklab,var(--destructive)_10%,var(--background))] !text-destructive !border-destructive/25 [&_svg]:!text-destructive [&_[data-title]]:!text-destructive [&_[data-description]]:!text-destructive dark:!bg-[color-mix(in_oklab,var(--destructive)_18%,var(--background))] dark:!border-destructive/35",
          warning:
            "!bg-[color-mix(in_oklab,var(--warning)_10%,var(--background))] !text-warning-foreground !border-warning/25 [&_svg]:!text-warning-foreground [&_[data-title]]:!text-warning-foreground [&_[data-description]]:!text-warning-foreground dark:!bg-[color-mix(in_oklab,var(--warning)_18%,var(--background))] dark:!text-warning dark:!border-warning/35 dark:[&_svg]:!text-warning dark:[&_[data-title]]:!text-warning dark:[&_[data-description]]:!text-warning",
          info:
            "!bg-[color-mix(in_oklab,var(--info)_10%,var(--background))] !text-info !border-info/25 [&_svg]:!text-info [&_[data-title]]:!text-info [&_[data-description]]:!text-info dark:!bg-[color-mix(in_oklab,var(--info)_18%,var(--background))] dark:!border-info/35",
        },
      }}
      {...props}
    />
  );
}

export { Toaster };
