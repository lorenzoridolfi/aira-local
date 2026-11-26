'use client';

import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { cn } from '../lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';

// Variants for TabsList
const tabsListVariants = cva('flex items-center shrink-0', {
  variants: {
    variant: {
      default: 'bg-accent/10 p-1',
      button: '',
      line: 'border-b border-border',
      ghost: '',
    },
    shape: {
      default: '',
      pill: '',
    },
    size: {
      lg: 'gap-2.5',
      md: 'gap-2',
      sm: 'gap-1.5',
      xs: 'gap-1',
    },
  },
  compoundVariants: [
    { variant: 'default', size: 'lg', className: 'p-1.5 gap-2.5' },
    { variant: 'default', size: 'md', className: 'p-1 gap-2' },
    { variant: 'default', size: 'sm', className: 'p-1 gap-1.5' },
    { variant: 'default', size: 'xs', className: 'p-1 gap-1' },

    { variant: 'ghost', size: 'lg', className: 'gap-4' },
    { variant: 'ghost', size: 'md', className: 'gap-3' },
    { variant: 'ghost', size: 'sm', className: 'gap-2' },
    { variant: 'ghost', size: 'xs', className: 'gap-2' },

    {
      variant: 'default',
      shape: 'default',
      size: 'lg',
      className: 'rounded-lg',
    },
    {
      variant: 'default',
      shape: 'default',
      size: 'md',
      className: 'rounded-lg',
    },
    {
      variant: 'default',
      shape: 'default',
      size: 'sm',
      className: 'rounded-md',
    },
    {
      variant: 'default',
      shape: 'default',
      size: 'xs',
      className: 'rounded-md',
    },

    { variant: 'line', size: 'lg', className: 'gap-0' },
    { variant: 'line', size: 'md', className: 'gap-0' },
    { variant: 'line', size: 'sm', className: 'gap-0' },
    { variant: 'line', size: 'xs', className: 'gap-0' },

    {
      variant: 'default',
      shape: 'pill',
      className: 'rounded-full [&_[role=tab]]:rounded-full',
    },
    {
      variant: 'button',
      shape: 'pill',
      className: 'rounded-full [&_[role=tab]]:rounded-full',
    },
  ],
  defaultVariants: {
    variant: 'default',
    size: 'md',
  },
});

// Variants for TabsTrigger
const tabsTriggerVariants = cva(
  'shrink-0 cursor-pointer whitespace-nowrap inline-flex justify-center items-center font-medium transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:shrink-0 [&_svg]:text-muted-foreground [&:hover_svg]:text-primary [&[data-state=active]_svg]:text-primary',
  {
    variants: {
      variant: {
        default:
          'text-muted-foreground hover:text-foreground hover:bg-accent/12 dark:hover:bg-accent/10 data-[state=active]:text-foreground data-[state=active]:bg-accent/10 dark:data-[state=active]:bg-accent/20 data-[state=active]:hover:bg-accent/15',
        button:
          'rounded-lg text-muted-foreground hover:bg-accent/12 hover:text-foreground data-[state=active]:bg-accent/10 data-[state=active]:text-accent-foreground data-[state=active]:hover:bg-accent/15',
        line: 'rounded-t-xs border-b-2 text-muted-foreground border-transparent bg-transparent hover:bg-accent/10 hover:text-accent-foreground data-[state=active]:bg-transparent data-[state=active]:border-primary data-[state=active]:text-accent-foreground',
        ghost:
          'text-muted-foreground hover:text-foreground focus-visible:ring-0 focus-visible:border-transparent data-[state=active]:text-foreground data-[state=active]:font-semibold disabled:!opacity-100 disabled:text-muted-foreground/40 data-disabled:!opacity-100 data-disabled:text-muted-foreground/40',
      },
      size: {
        lg: 'gap-2.5 [&_svg]:size-5 text-sm',
        md: 'gap-2 [&_svg]:size-4 text-sm',
        sm: 'gap-1.5 [&_svg]:size-3.5 text-xs',
        xs: 'gap-1 [&_svg]:size-3.5 text-xs',
      },
    },
    compoundVariants: [
      { variant: 'default', size: 'lg', className: 'py-2.5 px-4 rounded-md' },
      { variant: 'default', size: 'md', className: 'py-1.5 px-3 rounded-md' },
      { variant: 'default', size: 'sm', className: 'py-1.5 px-2.5 rounded-sm' },
      { variant: 'default', size: 'xs', className: 'py-1 px-2 rounded-sm' },

      { variant: 'button', size: 'lg', className: 'py-3 px-4 rounded-[var(--radius-button-md)]' },
      { variant: 'button', size: 'md', className: 'py-2.5 px-3 rounded-[var(--radius-button-md)]' },
      { variant: 'button', size: 'sm', className: 'py-2 px-2.5 rounded-[var(--radius-button-sm)]' },
      { variant: 'button', size: 'xs', className: 'py-1.5 px-2 rounded-[var(--radius-button-xs)]' },

      { variant: 'line', size: 'lg', className: 'py-3 px-5' },
      { variant: 'line', size: 'md', className: 'py-2.5 px-4' },
      { variant: 'line', size: 'sm', className: 'py-2 px-4' },
      { variant: 'line', size: 'xs', className: 'py-1.5 px-3' },

      { variant: 'ghost', size: 'lg', className: 'py-2.5 px-4 rounded-md' },
      { variant: 'ghost', size: 'md', className: 'py-1.5 px-3 rounded-md' },
      { variant: 'ghost', size: 'sm', className: 'py-1.5 px-2.5 rounded-sm' },
      { variant: 'ghost', size: 'xs', className: 'py-1 px-2 rounded-sm' },
    ],
    defaultVariants: {
      variant: 'default',
      size: 'md',
    },
  },
);

// Variants for TabsContent
const tabsContentVariants = cva(
  'mt-2.5 outline-none focus-visible:ring-ring/50 focus-visible:ring-[3px]',
  {
    variants: {
      variant: {
        default: '',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

// Context
type TabsContextType = {
  variant?: 'default' | 'button' | 'line' | 'ghost';
  size?: 'lg' | 'sm' | 'xs' | 'md';
};
const TabsContext = React.createContext<TabsContextType>({
  variant: 'default',
  size: 'md',
});

// Components
function Tabs({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Root>) {
  return <TabsPrimitive.Root data-slot="tabs" className={cn('', className)} {...props} />;
}

type TabsListOverflow = 'visible' | 'scroll';

function TabsList({
  className,
  variant = 'default',
  shape = 'default',
  size = 'md',
  overflow = 'visible',
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> &
  VariantProps<typeof tabsListVariants> & {
    /**
     * `scroll`: lista vira scroll horizontal silencioso quando os items
     * excedem a largura disponível (mobile-friendly). Override do
     * `shrink-0` base via `shrink min-w-0 max-w-full`.
     */
    overflow?: TabsListOverflow;
  }) {
  return (
    <TabsContext.Provider value={{ variant: variant || 'default', size: size || 'md' }}>
      <TabsPrimitive.List
        data-slot="tabs-list"
        data-variant={variant || 'default'}
        data-overflow={overflow}
        className={cn(
          tabsListVariants({ variant, shape, size }),
          overflow === 'scroll' &&
            'shrink min-w-0 max-w-full overflow-x-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden',
          className,
        )}
        {...props}
      />
    </TabsContext.Provider>
  );
}

function TabsTrigger({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  const { variant, size } = React.useContext(TabsContext);

  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      data-variant={variant || 'default'}
      className={cn(tabsTriggerVariants({ variant, size }), className)}
      {...props}
    />
  );
}

function TabsContent({
  className,
  variant,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Content> & VariantProps<typeof tabsContentVariants>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn(tabsContentVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
