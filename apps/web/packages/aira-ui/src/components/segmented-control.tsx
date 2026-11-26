import * as React from "react";
import { motion, AnimatePresence } from "motion/react";

export interface SegmentedControlOption {
  value: string;
  label: string;
  icon?: React.ElementType;
  activeColor?: string;
  activeBg?: string;
}

export interface SegmentedControlProps {
  options: SegmentedControlOption[];
  value: string;
  onChange: (value: string) => void;
  className?: string;
}

export function SegmentedControl({
  options,
  value,
  onChange,
  className = "",
}: SegmentedControlProps) {
  return (
    <div
      data-slot="segmented-control"
      className={`flex items-center gap-1 p-1 rounded-full bg-muted border border-border ${className}`}
    >
      {options.map((option) => {
        const isSelected = option.value === value;
        const Icon = option.icon;

        return (
          <motion.button
            key={option.value}
            layout
            onClick={() => onChange(option.value)}
            className={`
              relative flex items-center justify-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px] overflow-hidden
              ${isSelected ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground"}
            `}
            style={isSelected && option.activeColor ? { color: option.activeColor } : {}}
            transition={{
              type: "spring",
              stiffness: 200,
              damping: 25
            }}
          >
            {isSelected && (
              <motion.div
                layoutId="segmented-control-active"
                className="absolute inset-0 rounded-full shadow-sm bg-primary"
                initial={false}
                transition={{ type: "spring", stiffness: 200, damping: 25 }}
                style={{
                  backgroundColor: option.activeBg,
                  boxShadow: option.activeColor ? `0 0 0 1px ${option.activeColor}` : undefined
                }}
              />
            )}
            
            <span className="relative z-10 flex items-center gap-2">
              {Icon && <Icon size={14} />}
              
              <AnimatePresence mode="wait" initial={false}>
                {isSelected && (
                  <motion.span
                    initial={{ width: 0, opacity: 0 }}
                    animate={{ width: "auto", opacity: 1 }}
                    exit={{ width: 0, opacity: 0 }}
                    transition={{ 
                      width: { type: "spring", stiffness: 200, damping: 25 },
                      opacity: { duration: 0.2 } 
                    }}
                    className="whitespace-nowrap overflow-hidden"
                  >
                    {option.label}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
          </motion.button>
        );
      })}
    </div>
  );
}

