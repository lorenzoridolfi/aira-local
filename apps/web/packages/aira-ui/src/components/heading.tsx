import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../lib/utils"

const headingVariants = cva(
  "text-foreground transition-colors", // Classes base — fonte aplicada por variante
  {
    variants: {
      variant: {
        h1: "font-dm-sans text-[length:var(--text-h1)] font-medium leading-[1.2] tracking-[-0.02em]",
        h2: "font-dm-sans text-[length:var(--text-h2)] font-semibold leading-[1.2] tracking-[-0.02em]",
        h3: "font-dm-sans text-[length:var(--text-h3)] font-semibold leading-[1.3]",
        h4: "font-dm-sans text-[length:var(--text-h4)] font-semibold leading-[1.4] tracking-[-0.01em]",
        // h5/h6 — small headings (modal titles, section titles em cards/painéis).
        // Inherit font-inter do body para combinar com texto inline em cards
        // (caller pode override via className="font-dm-sans").
        h5: "text-[length:var(--text-h5)] font-semibold leading-tight",
        h6: "text-[length:var(--text-h6)] font-semibold leading-tight",
      },
      weight: {
        semibold: "font-semibold",
        medium: "font-medium",
        regular: "font-normal",
      },
    },
    compoundVariants: [
      // Pesos padrão por variante quando nada é passado.
      { variant: "h1", className: "font-medium" },
      { variant: "h2", className: "font-semibold" },
      { variant: "h3", className: "font-semibold" },
      { variant: "h4", className: "font-semibold" },
      { variant: "h5", className: "font-semibold" },
      { variant: "h6", className: "font-semibold" },
    ],
    defaultVariants: {
      variant: "h2",
      weight: "semibold",
    },
  }
)

export interface HeadingProps
  extends React.HTMLAttributes<HTMLHeadingElement>,
    VariantProps<typeof headingVariants> {
  as?: "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "span"
}

const Heading = React.forwardRef<HTMLHeadingElement, HeadingProps>(
  ({ className, variant, weight, as: Component, ...props }, ref) => {
    // Se o usuário não definir o 'as', tentamos usar o mesmo nome da variante
    const Tag = Component || (variant as any) || "h2"
    
    return (
      <Tag
        data-slot="heading"
        className={cn(headingVariants({ variant, weight, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Heading.displayName = "Heading"

export { Heading, headingVariants }

