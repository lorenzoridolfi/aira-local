import * as React from "react";

import { cn } from "../lib/utils";

interface MjvLogoProps extends React.SVGProps<SVGSVGElement> {}

/**
 * MjvLogo — marca da MJV (a empresa). Texto "MJV" em `currentColor`,
 * adaptando ao texto pai. Apresentado em viewBox 177×68 — escalar via
 * className (default `h-6 w-auto`).
 *
 * Hover/active opacity automático quando `onClick` é fornecido.
 */
export function MjvLogo({ className, onClick, ...props }: MjvLogoProps) {
  const isInteractive = typeof onClick === "function";

  return (
    <svg
      viewBox="0 0 177 68"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      data-slot="mjv-logo"
      role="img"
      aria-label="MJV"
      onClick={onClick}
      className={cn(
        "h-6 w-auto",
        isInteractive && "cursor-pointer transition-opacity duration-150 hover:opacity-70 active:opacity-50",
        className,
      )}
      {...props}
    >
      <path d="M39.1903 38.0236L39.2157 37.9029L46.5982 66.5046H29.3997L19.6102 28.5063V66.5046H0V0.0253604H29.3997L39.1903 38.0236Z" fill="currentColor" />
      <path d="M78.3794 66.5046H58.7981L58.7715 28.5063L49.7611 63.5615L41.1721 30.3081L48.9821 0.0253604H78.3794V66.5046Z" fill="currentColor" />
      <path d="M121.539 26.7057V38.997C121.539 49.0262 119.13 56.2085 114.185 60.9301C109.64 65.2385 103.16 67.333 94.3231 67.333C90.2826 67.333 85.31 67.0407 82.2983 66.4804V49.4153C84.0299 49.9755 88.1745 51.3148 92.6432 51.3149C95.8294 51.3145 97.9636 50.1212 99.37 48.5881C101.053 46.7394 101.879 43.5251 101.88 38.8038V0H113.605L121.539 26.7057Z" fill="currentColor" />
      <path d="M146.944 38.0236L156.737 0H176.344L156.737 66.4804H137.152L117.572 0H137.152L146.944 38.0236Z" fill="currentColor" />
    </svg>
  );
}
