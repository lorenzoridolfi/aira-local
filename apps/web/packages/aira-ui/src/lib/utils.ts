import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/* tailwind-merge default knows only Tailwind defaults (text-xs/-sm/-base/-lg).
   Without this extension, classes like `text-small text-caption` (CVA base +
   size override in Button/Tabs) both reach the DOM, and CSS source order
   decides which wins — fonts swap unpredictably between sizes. Listing the
   custom font-size token names here makes twMerge dedupe properly. Same for
   the typography-component classes (Lead/Blockquote etc.) and the radius
   tokens used inline via rounded-[var(--radius-*)]. */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        { text: ["h1", "h2", "h3", "h4", "body", "small", "caption", "tiny"] },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
