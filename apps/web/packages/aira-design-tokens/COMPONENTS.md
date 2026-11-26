# Aira UI - Component Catalog

> Reference for all 61 component files + 5 compound patterns in `@aira/ui`.
> 60 `.tsx` component files + 1 `.ts` hook + 5 patterns (`aira-ui/src/patterns/`).

---

## Summary Table

| Component | Exports | Radix | Token CSS | Pattern |
|-----------|---------|-------|-----------|---------|
| Accordion | Accordion, AccordionItem, AccordionTrigger, AccordionContent | `@radix-ui/react-accordion` | -- | function |
| AlertDialog | AlertDialog, AlertDialogPortal, AlertDialogOverlay, AlertDialogTrigger, AlertDialogContent, AlertDialogHeader, AlertDialogFooter, AlertDialogTitle, AlertDialogDescription, AlertDialogAction, AlertDialogCancel | `@radix-ui/react-alert-dialog` | -- | mixed (forwardRef: Overlay) |
| Alert | Alert, AlertTitle, AlertDescription | -- | -- | function |
| AspectRatio | AspectRatio | `@radix-ui/react-aspect-ratio` | -- | function |
| Avatar | Avatar, AvatarImage, AvatarFallback | `@radix-ui/react-avatar` | -- | function |
| Badge | Badge, badgeVariants | `@radix-ui/react-slot` | -- | function |
| Breadcrumb | Breadcrumb, BreadcrumbList, BreadcrumbItem, BreadcrumbLink, BreadcrumbPage, BreadcrumbSeparator, BreadcrumbEllipsis | `@radix-ui/react-slot` | -- | function |
| Button | Button, buttonVariants | `@radix-ui/react-slot` | `.btn-*` | forwardRef |
| ButtonGroup | ButtonGroup | -- | `.aira-button-group` | function |
| Calendar | Calendar | -- | -- | function |
| Card | Card, CardHeader, CardTitle, CardDescription, CardAction, CardContent, CardFooter | -- | `.aira-card-interactive` | function |
| Carousel | Carousel, CarouselContent, CarouselItem, CarouselPrevious, CarouselNext, CarouselApi (type) | -- | -- | function |
| Chart | ChartContainer, ChartTooltip, ChartTooltipContent, ChartLegend, ChartLegendContent, ChartStyle | -- | -- | function |
| Checkbox | Checkbox | `@radix-ui/react-checkbox` | -- | function |
| Collapsible | Collapsible, CollapsibleTrigger, CollapsibleContent | `@radix-ui/react-collapsible` | -- | function |
| Command | Command, CommandDialog, CommandInput, CommandList, CommandEmpty, CommandGroup, CommandItem, CommandShortcut, CommandSeparator | -- | -- | function |
| ContextMenu | ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem, ContextMenuCheckboxItem, ContextMenuRadioItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuShortcut, ContextMenuGroup, ContextMenuPortal, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger, ContextMenuRadioGroup | `@radix-ui/react-context-menu` | -- | function |
| Dialog | Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogOverlay, DialogPortal, DialogTitle, DialogTrigger | `@radix-ui/react-dialog` | -- | forwardRef |
| Drawer | Drawer, DrawerPortal, DrawerOverlay, DrawerTrigger, DrawerClose, DrawerContent, DrawerHeader, DrawerFooter, DrawerTitle, DrawerDescription | -- | -- | function |
| DropdownMenu | DropdownMenu, DropdownMenuPortal, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuItem, DropdownMenuCheckboxItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent | `@radix-ui/react-dropdown-menu` | `.aira-dropdown-*` | forwardRef |
| Empty | Empty, EmptyIcon, EmptyTitle, EmptyDescription, EmptyAction | -- | `.aira-empty-*` | function |
| FacetedFilter | FacetedFilter | -- | -- | function |
| Field | Field, FieldLabel, FieldDescription, FieldError | -- | -- | function |
| Form | Form, FormField, FormItem, FormLabel, FormControl, FormDescription, FormMessage, useFormField | `@radix-ui/react-label`, `@radix-ui/react-slot` | -- | mixed (function + const) |
| Heading | Heading, headingVariants | -- | -- | forwardRef |
| HoverCard | HoverCard, HoverCardTrigger, HoverCardContent | `@radix-ui/react-hover-card` | -- | function |
| InputOTP | InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator | -- | -- | function |
| Input | Input | -- | `.aira-input` | forwardRef |
| InputGroup | InputGroup, InputGroupPrefix, InputGroupSuffix | -- | `.aira-input-group-*` | function |
| ItemList | ItemList, ItemRow, ItemRowDetail | `@radix-ui/react-accordion` | -- | function |
| Kbd | Kbd | -- | `.aira-kbd` | function |
| Label | Label | `@radix-ui/react-label` | -- | function |
| Menubar | Menubar, MenubarPortal, MenubarMenu, MenubarTrigger, MenubarContent, MenubarGroup, MenubarSeparator, MenubarLabel, MenubarItem, MenubarShortcut, MenubarCheckboxItem, MenubarRadioGroup, MenubarRadioItem, MenubarSub, MenubarSubTrigger, MenubarSubContent | `@radix-ui/react-menubar` | -- | function |
| NativeSelect | NativeSelect | -- | `.aira-native-select` | function |
| NavigationMenu | NavigationMenu, NavigationMenuList, NavigationMenuItem, NavigationMenuContent, NavigationMenuTrigger, NavigationMenuLink, NavigationMenuIndicator, NavigationMenuViewport, navigationMenuTriggerStyle | `@radix-ui/react-navigation-menu` | -- | function |
| Pagination | Pagination, PaginationContent, PaginationLink, PaginationItem, PaginationPrevious, PaginationNext, PaginationEllipsis | -- | -- | function |
| Popover | Popover, PopoverTrigger, PopoverContent, PopoverAnchor | `@radix-ui/react-popover` | -- | forwardRef |
| Progress | Progress | `@radix-ui/react-progress` | -- | function |
| RadioGroup | RadioGroup, RadioGroupItem | `@radix-ui/react-radio-group` | -- | function |
| Resizable | ResizablePanelGroup, ResizablePanel, ResizableHandle | -- | -- | function |
| ScrollArea | ScrollArea, ScrollBar | `@radix-ui/react-scroll-area` | -- | forwardRef |
| SegmentedControl | SegmentedControl | -- | -- | function |
| Select | Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectScrollDownButton, SelectScrollUpButton, SelectSeparator, SelectTrigger, SelectValue | `@radix-ui/react-select` | -- | function |
| Separator | Separator | `@radix-ui/react-separator` | -- | function |
| Sheet | Sheet, SheetTrigger, SheetClose, SheetContent, SheetHeader, SheetFooter, SheetTitle, SheetDescription | `@radix-ui/react-dialog` | -- | forwardRef |
| ShineBorder | ShineBorder | -- | -- | function |
| Sidebar | Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupAction, SidebarGroupContent, SidebarGroupLabel, SidebarHeader, SidebarInput, SidebarInset, SidebarMenu, SidebarMenuAction, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarMenuSkeleton, SidebarMenuSub, SidebarMenuSubButton, SidebarMenuSubItem, SidebarProvider, SidebarRail, SidebarSeparator, SidebarTrigger, useSidebar | `@radix-ui/react-slot` | -- | function |
| Skeleton | Skeleton | -- | `.aira-skeleton` | function |
| Slider | Slider | `@radix-ui/react-slider` | -- | function |
| Sonner | Toaster | -- | -- | function |
| Spinner | Spinner, spinnerVariants | -- | `.aira-spinner-*` | function |
| Switch | Switch | `@radix-ui/react-switch` | `.aira-switch-*` | function |
| Table | Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption | -- | `.aira-table-*` | mixed (forwardRef: TableRow) |
| Tabs | Tabs, TabsContent, TabsList, TabsTrigger | `@radix-ui/react-tabs` | `.tab-aira`, `.tabs-list-*`, `.tabs-trigger-*` | function |
| TagsInput | TagsInput | -- | -- | function |
| Textarea | Textarea | -- | -- | forwardRef |
| Toggle | Toggle, toggleVariants | `@radix-ui/react-toggle` | -- | function |
| ToggleGroup | ToggleGroup, ToggleGroupItem | `@radix-ui/react-toggle-group` | -- | function |
| Tooltip | Tooltip, TooltipTrigger, TooltipContent, TooltipProvider | `@radix-ui/react-tooltip` | `.aira-tooltip-content` | mixed (forwardRef: Trigger, Content) |
| Typography | Paragraph, Lead, Blockquote, InlineCode, List, Muted | -- | `.aira-lead`, `.aira-blockquote`, `.aira-inline-code`, `.aira-muted` | function |
| VisuallyHidden | VisuallyHidden | `@radix-ui/react-visually-hidden` | -- | const alias |
| use-mobile (hook) | useIsMobile | -- | -- | hook |

---

## Token CSS Coverage

Components with `@aira/design-tokens` CSS classes (in `components.css` + `tailwind-preset.css`):

| Component | Token Classes | Priority |
|-----------|--------------|----------|
| **Button** | `.btn`, `.btn-secondary`, `.btn-outline`, `.btn-ghost`, `.btn-destructive`, `.btn-sm`, `.btn-lg`, `.btn-icon` | Core |
| **Tabs** | `.tab-aira`, `.tabs-list-default`, `.tabs-trigger-default`, `.tabs-list-line`, `.tabs-trigger-line`, `.tabs-list-button`, `.tabs-trigger-button`, `.tabs-sm`/`md`/`lg`/`xs` | Core |
| **Card** | `.aira-card-interactive` | Core |
| **Input** | `.aira-input` (+ file variant) | P0 |
| **Badge** | `.aira-badge`, `.aira-badge-secondary`, `.aira-badge-destructive`, `.aira-badge-outline`, `.aira-badge-ghost` | P0 |
| **Textarea** | `.aira-textarea` | P0 |
| **Dialog** | `.aira-dialog-overlay`, `.aira-dialog-content`, `.aira-dialog-header`, `.aira-dialog-footer`, `.aira-dialog-title`, `.aira-dialog-description` | P1 |
| **Dropdown** | `.aira-dropdown-content`, `.aira-dropdown-item`, `.aira-dropdown-separator`, `.aira-dropdown-label` | P1 |
| **Select** | `.aira-select-trigger`, `.aira-select-content`, `.aira-select-item`, `.aira-select-separator`, `.aira-select-label` | P1 |
| **Alert** | `.aira-alert`, `.aira-alert-destructive`, `.aira-alert-success`, `.aira-alert-warning`, `.aira-alert-info` | P1 |
| **Tooltip** | `.aira-tooltip-content` | P1 |
| **Table** | `.aira-table-container`, `.aira-table` (auto-styles th/td/tr/caption/tfoot) | P2 |
| **Skeleton** | `.aira-skeleton` (with shimmer pseudo-element) | P2 |
| **Separator** | `.aira-separator`, `.aira-separator-vertical` | P2 |
| **Avatar** | `.aira-avatar`, `.aira-avatar-fallback` | P2 |
| **Progress** | `.aira-progress`, `.aira-progress-indicator` | P2 |
| **Switch** | `.aira-switch`, `.aira-switch-thumb` | P2 |
| **Checkbox** | `.aira-checkbox` | P2 |
| **RadioGroup** | `.aira-radio-group`, `.aira-radio-group-item` | P2 |
| **Spinner** | `.aira-spinner`, `.aira-spinner-sm`, `-md`, `-lg` | New (Phase 2) |
| **Empty** | `.aira-empty`, `.aira-empty-compact`, `-full-page`, `-icon`, `-title`, `-description` | New (Phase 2) |
| **Kbd** | `.aira-kbd` | New (Phase 2) |
| **InputGroup** | `.aira-input-group`, `.aira-input-group-prefix`, `-suffix` | New (Phase 2) |
| **ButtonGroup** | `.aira-button-group` | New (Phase 2) |
| **NativeSelect** | `.aira-native-select` | New (Phase 2) |
| **Typography** | `.aira-lead`, `.aira-blockquote`, `.aira-inline-code`, `.aira-muted` | New (Phase 2) |

---

## Detailed Component Reference

### Form Components

#### Button (`button.tsx`)
- **Exports:** `Button`, `buttonVariants`
- **Radix:** `@radix-ui/react-slot` (asChild)
- **CVA variants:**
  - `variant`: default, destructive, outline, secondary, ghost, link, dashed, loading, active, nav
  - `size`: default (h-10), sm (h-9), lg (h-11), icon (h-10 w-10)
- **data-slot:** none (uses `data-slot` indirectly via buttonVariants)
- **Pattern:** forwardRef
- **Token CSS:** `.btn`, `.btn-secondary`, `.btn-outline`, `.btn-ghost`, `.btn-destructive` + sizes
- **Notes:** Has `isLoading` prop that swaps variant to "loading" and adds `Loader2` spinner. Uses `--radius-button-md` / `--radius-button-sm` custom properties.

#### Input (`input.tsx`)
- **Exports:** `Input`
- **Radix:** none
- **CVA variants:** none
- **data-slot:** `input`
- **Pattern:** forwardRef
- **Token CSS:** --

#### Textarea (`textarea.tsx`)
- **Exports:** `Textarea`
- **Radix:** none
- **CVA variants:** none
- **data-slot:** `textarea`
- **Pattern:** forwardRef
- **Token CSS:** --

#### Checkbox (`checkbox.tsx`)
- **Exports:** `Checkbox`
- **Radix:** `@radix-ui/react-checkbox`
- **CVA variants:** none
- **data-slot:** `checkbox`, `checkbox-indicator`
- **Pattern:** function
- **Token CSS:** --

#### RadioGroup (`radio-group.tsx`)
- **Exports:** `RadioGroup`, `RadioGroupItem`
- **Radix:** `@radix-ui/react-radio-group`
- **CVA variants:** none
- **data-slot:** `radio-group`, `radio-group-item`, `radio-group-indicator`
- **Pattern:** function
- **Token CSS:** --

#### Select (`select.tsx`)
- **Exports:** `Select`, `SelectContent`, `SelectGroup`, `SelectItem`, `SelectLabel`, `SelectScrollDownButton`, `SelectScrollUpButton`, `SelectSeparator`, `SelectTrigger`, `SelectValue`
- **Radix:** `@radix-ui/react-select`
- **CVA variants:** none (size via `data-size` prop: "sm" | "default")
- **data-slot:** `select`, `select-trigger`, `select-content`, `select-item`, `select-label`, `select-separator`, `select-scroll-up-button`, `select-scroll-down-button`, `select-value`, `select-group`
- **Pattern:** function
- **Token CSS:** --

#### Switch (`switch.tsx`)
- **Exports:** `Switch`
- **Radix:** `@radix-ui/react-switch`
- **CVA variants:** none
- **data-slot:** `switch`, `switch-thumb`
- **Pattern:** function
- **Token CSS:** --

#### Slider (`slider.tsx`)
- **Exports:** `Slider`
- **Radix:** `@radix-ui/react-slider`
- **CVA variants:** none
- **data-slot:** `slider`, `slider-track`, `slider-range`, `slider-thumb`
- **Pattern:** function
- **Token CSS:** --

#### Label (`label.tsx`)
- **Exports:** `Label`
- **Radix:** `@radix-ui/react-label`
- **CVA variants:** none
- **data-slot:** `label`
- **Pattern:** function
- **Token CSS:** --

#### Form (`form.tsx`)
- **Exports:** `Form`, `FormField`, `FormItem`, `FormLabel`, `FormControl`, `FormDescription`, `FormMessage`, `useFormField`
- **Radix:** `@radix-ui/react-label`, `@radix-ui/react-slot`
- **External deps:** `react-hook-form` (FormProvider, Controller, useFormContext, useFormState)
- **CVA variants:** none
- **data-slot:** `form-item`, `form-label`, `form-control`, `form-description`, `form-message`
- **Pattern:** mixed (function components + const FormField)
- **Token CSS:** --

#### InputOTP (`input-otp.tsx`)
- **Exports:** `InputOTP`, `InputOTPGroup`, `InputOTPSlot`, `InputOTPSeparator`
- **Radix:** none
- **External deps:** `input-otp` (OTPInput, OTPInputContext)
- **CVA variants:** none
- **data-slot:** `input-otp`, `input-otp-group`, `input-otp-slot`, `input-otp-separator`
- **Pattern:** function
- **Token CSS:** --

#### Calendar (`calendar.tsx`)
- **Exports:** `Calendar`
- **Radix:** none
- **External deps:** `react-day-picker` (DayPicker)
- **CVA variants:** none
- **data-slot:** none (DayPicker manages its own classNames)
- **Pattern:** function
- **Token CSS:** --

#### Toggle (`toggle.tsx`)
- **Exports:** `Toggle`, `toggleVariants`
- **Radix:** `@radix-ui/react-toggle`
- **CVA variants:**
  - `variant`: default, outline
  - `size`: default (h-9), sm (h-8), lg (h-10)
- **data-slot:** `toggle`
- **Pattern:** function
- **Token CSS:** --

#### ToggleGroup (`toggle-group.tsx`)
- **Exports:** `ToggleGroup`, `ToggleGroupItem`
- **Radix:** `@radix-ui/react-toggle-group`
- **CVA variants:** inherits from `toggleVariants`
- **data-slot:** `toggle-group`, `toggle-group-item`
- **Pattern:** function
- **Token CSS:** --

---

### Layout Components

#### Card (`card.tsx`)
- **Exports:** `Card`, `CardHeader`, `CardFooter`, `CardTitle`, `CardAction`, `CardDescription`, `CardContent`
- **Radix:** none
- **CVA variants:** none
- **data-slot:** `card`, `card-header`, `card-title`, `card-description`, `card-action`, `card-content`, `card-footer`
- **Pattern:** function
- **Token CSS:** `.aira-card-interactive`

#### Tabs (`tabs.tsx`)
- **Exports:** `Tabs`, `TabsContent`, `TabsList`, `TabsTrigger`
- **Radix:** `@radix-ui/react-tabs`
- **CVA variants:**
  - TabsList (`tabsListVariants`):
    - `variant`: default, button, line
    - `shape`: default, pill
    - `size`: lg, md, sm, xs
  - TabsTrigger (`tabsTriggerVariants`):
    - `variant`: default, button, line
    - `size`: lg, md, sm, xs
  - TabsContent (`tabsContentVariants`):
    - `variant`: default
- **data-slot:** `tabs`, `tabs-list`, `tabs-trigger`, `tabs-content`
- **Pattern:** function
- **Token CSS:** `.tab-aira`, `.tabs-list-default`, `.tabs-trigger-default`, `.tabs-list-line`, `.tabs-trigger-line`, `.tabs-list-button`, `.tabs-trigger-button` + sizes
- **Notes:** Uses React Context to propagate variant/size from TabsList to TabsTrigger automatically.

#### Separator (`separator.tsx`)
- **Exports:** `Separator`
- **Radix:** `@radix-ui/react-separator`
- **CVA variants:** none
- **data-slot:** `separator-root`
- **Pattern:** function
- **Token CSS:** --

#### AspectRatio (`aspect-ratio.tsx`)
- **Exports:** `AspectRatio`
- **Radix:** `@radix-ui/react-aspect-ratio`
- **CVA variants:** none
- **data-slot:** `aspect-ratio`
- **Pattern:** function
- **Token CSS:** --

#### ScrollArea (`scroll-area.tsx`)
- **Exports:** `ScrollArea`, `ScrollBar`
- **Radix:** `@radix-ui/react-scroll-area`
- **CVA variants:** none
- **data-slot:** `scroll-area`, `scroll-area-viewport`, `scroll-area-scrollbar`, `scroll-area-thumb`
- **Pattern:** forwardRef
- **Token CSS:** --

#### Resizable (`resizable.tsx`)
- **Exports:** `ResizablePanelGroup`, `ResizablePanel`, `ResizableHandle`
- **Radix:** none
- **External deps:** `react-resizable-panels` (PanelGroup, Panel, PanelResizeHandle)
- **CVA variants:** none
- **data-slot:** `resizable-panel-group`, `resizable-panel`, `resizable-handle`
- **Pattern:** function
- **Token CSS:** --

#### Sidebar (`sidebar.tsx`)
- **Exports:** `Sidebar`, `SidebarContent`, `SidebarFooter`, `SidebarGroup`, `SidebarGroupAction`, `SidebarGroupContent`, `SidebarGroupLabel`, `SidebarHeader`, `SidebarInput`, `SidebarInset`, `SidebarMenu`, `SidebarMenuAction`, `SidebarMenuBadge`, `SidebarMenuButton`, `SidebarMenuItem`, `SidebarMenuSkeleton`, `SidebarMenuSub`, `SidebarMenuSubButton`, `SidebarMenuSubItem`, `SidebarProvider`, `SidebarRail`, `SidebarSeparator`, `SidebarTrigger`, `useSidebar`
- **Radix:** `@radix-ui/react-slot` (asChild)
- **CVA variants:**
  - `sidebarMenuButtonVariants`:
    - `variant`: default, outline
    - `size`: default (h-8), sm (h-7), lg (h-12)
- **data-slot:** `sidebar-wrapper`, `sidebar`, `sidebar-trigger`, `sidebar-rail`, `sidebar-inset`, `sidebar-input`, `sidebar-header`, `sidebar-footer`, `sidebar-separator`, `sidebar-content`, `sidebar-group`, `sidebar-group-label`, `sidebar-group-action`, `sidebar-group-content`, `sidebar-menu`, `sidebar-menu-item`, `sidebar-menu-button`, `sidebar-menu-action`, `sidebar-menu-badge`, `sidebar-menu-skeleton`, `sidebar-menu-sub`, `sidebar-menu-sub-item`, `sidebar-menu-sub-button`, `sidebar-gap`, `sidebar-container`, `sidebar-inner`
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Largest component (700+ lines). Uses Sheet for mobile, cookie persistence, keyboard shortcut (Ctrl+B).

#### Table (`table.tsx`)
- **Exports:** `Table`, `TableHeader`, `TableBody`, `TableFooter`, `TableHead`, `TableRow`, `TableCell`, `TableCaption`
- **Radix:** none
- **CVA variants:** none
- **data-slot:** `table-container`, `table`, `table-header`, `table-body`, `table-footer`, `table-head`, `table-cell`, `table-caption`
- **Pattern:** mixed (forwardRef: TableRow)
- **Token CSS:** --

#### Skeleton (`skeleton.tsx`)
- **Exports:** `Skeleton`
- **Radix:** none
- **CVA variants:** none
- **data-slot:** `skeleton`
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Custom shimmer animation via inline style gradient.

#### Collapsible (`collapsible.tsx`)
- **Exports:** `Collapsible`, `CollapsibleTrigger`, `CollapsibleContent`
- **Radix:** `@radix-ui/react-collapsible`
- **CVA variants:** none
- **data-slot:** `collapsible`, `collapsible-trigger`, `collapsible-content`
- **Pattern:** function
- **Token CSS:** --

#### Accordion (`accordion.tsx`)
- **Exports:** `Accordion`, `AccordionItem`, `AccordionTrigger`, `AccordionContent`
- **Radix:** `@radix-ui/react-accordion`
- **CVA variants:** none
- **data-slot:** `accordion`, `accordion-item`, `accordion-trigger`, `accordion-content`
- **Pattern:** function
- **Token CSS:** --

---

### Feedback Components

#### Alert (`alert.tsx`)
- **Exports:** `Alert`, `AlertTitle`, `AlertDescription`
- **Radix:** none
- **CVA variants:**
  - `variant`: default, destructive, error, success, warning, info
- **data-slot:** `alert`, `alert-title`, `alert-description`
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Uses semantic color tokens (success, warning, info). Error is an alias for destructive.

#### AlertDialog (`alert-dialog.tsx`)
- **Exports:** `AlertDialog`, `AlertDialogPortal`, `AlertDialogOverlay`, `AlertDialogTrigger`, `AlertDialogContent`, `AlertDialogHeader`, `AlertDialogFooter`, `AlertDialogTitle`, `AlertDialogDescription`, `AlertDialogAction`, `AlertDialogCancel`
- **Radix:** `@radix-ui/react-alert-dialog`
- **CVA variants:** none (uses `buttonVariants` from Button)
- **data-slot:** `alert-dialog`, `alert-dialog-trigger`, `alert-dialog-portal`, `alert-dialog-overlay`, `alert-dialog-content`, `alert-dialog-header`, `alert-dialog-footer`, `alert-dialog-title`, `alert-dialog-description`
- **Pattern:** mixed (forwardRef: AlertDialogOverlay)
- **Token CSS:** --

#### Dialog (`dialog.tsx`)
- **Exports:** `Dialog`, `DialogClose`, `DialogContent`, `DialogDescription`, `DialogFooter`, `DialogHeader`, `DialogOverlay`, `DialogPortal`, `DialogTitle`, `DialogTrigger`
- **Radix:** `@radix-ui/react-dialog`
- **CVA variants:** none
- **data-slot:** `dialog-overlay`, `dialog-portal`, `dialog-content`, `dialog-header`, `dialog-footer`, `dialog-title`, `dialog-description`
- **Pattern:** forwardRef (Overlay, Content, Title, Description)
- **Token CSS:** --

#### Drawer (`drawer.tsx`)
- **Exports:** `Drawer`, `DrawerPortal`, `DrawerOverlay`, `DrawerTrigger`, `DrawerClose`, `DrawerContent`, `DrawerHeader`, `DrawerFooter`, `DrawerTitle`, `DrawerDescription`
- **Radix:** none
- **External deps:** `vaul` (Drawer primitive)
- **CVA variants:** none
- **data-slot:** `drawer`, `drawer-trigger`, `drawer-portal`, `drawer-close`, `drawer-overlay`, `drawer-content`, `drawer-header`, `drawer-footer`, `drawer-title`, `drawer-description`
- **Pattern:** function
- **Token CSS:** --

#### Sheet (`sheet.tsx`)
- **Exports:** `Sheet`, `SheetTrigger`, `SheetClose`, `SheetContent`, `SheetHeader`, `SheetFooter`, `SheetTitle`, `SheetDescription`
- **Radix:** `@radix-ui/react-dialog` (uses Dialog primitives under the hood)
- **CVA variants:** none (side prop: "top" | "right" | "bottom" | "left")
- **data-slot:** `sheet`, `sheet-trigger`, `sheet-close`, `sheet-portal`, `sheet-overlay`, `sheet-content`, `sheet-header`, `sheet-footer`, `sheet-title`, `sheet-description`
- **Pattern:** forwardRef (Trigger, Close, Overlay, Content, Header, Footer, Title, Description)
- **Token CSS:** --
- **Notes:** Custom cubic-bezier transitions. Close button currently commented out.

#### Progress (`progress.tsx`)
- **Exports:** `Progress`
- **Radix:** `@radix-ui/react-progress`
- **CVA variants:** none
- **data-slot:** `progress`, `progress-indicator`
- **Pattern:** function
- **Token CSS:** --

#### Badge (`badge.tsx`)
- **Exports:** `Badge`, `badgeVariants`
- **Radix:** `@radix-ui/react-slot` (asChild)
- **CVA variants:**
  - `variant`: default, secondary, destructive, outline, ghost
- **data-slot:** `badge`
- **Pattern:** function
- **Token CSS:** --

#### Tooltip (`tooltip.tsx`)
- **Exports:** `Tooltip`, `TooltipTrigger`, `TooltipContent`, `TooltipProvider`
- **Radix:** `@radix-ui/react-tooltip`
- **CVA variants:** none
- **data-slot:** `tooltip-provider`, `tooltip`, `tooltip-trigger`, `tooltip-content`
- **Pattern:** mixed (forwardRef: TooltipTrigger, TooltipContent)
- **Token CSS:** --

#### Popover (`popover.tsx`)
- **Exports:** `Popover`, `PopoverTrigger`, `PopoverContent`, `PopoverAnchor`
- **Radix:** `@radix-ui/react-popover`
- **CVA variants:** none
- **data-slot:** `popover`, `popover-trigger`, `popover-content`, `popover-anchor`
- **Pattern:** forwardRef (Trigger, Content, Anchor)
- **Token CSS:** --

#### HoverCard (`hover-card.tsx`)
- **Exports:** `HoverCard`, `HoverCardTrigger`, `HoverCardContent`
- **Radix:** `@radix-ui/react-hover-card`
- **CVA variants:** none
- **data-slot:** `hover-card`, `hover-card-trigger`, `hover-card-content`, `hover-card-portal`
- **Pattern:** function
- **Token CSS:** --

---

### Menu Components

#### DropdownMenu (`dropdown-menu.tsx`)
- **Exports:** `DropdownMenu`, `DropdownMenuPortal`, `DropdownMenuTrigger`, `DropdownMenuContent`, `DropdownMenuGroup`, `DropdownMenuLabel`, `DropdownMenuItem`, `DropdownMenuCheckboxItem`, `DropdownMenuRadioGroup`, `DropdownMenuRadioItem`, `DropdownMenuSeparator`, `DropdownMenuShortcut`, `DropdownMenuSub`, `DropdownMenuSubTrigger`, `DropdownMenuSubContent`
- **Radix:** `@radix-ui/react-dropdown-menu`
- **CVA variants:** none
- **data-slot:** `dropdown-menu`, `dropdown-menu-portal`, `dropdown-menu-trigger`, `dropdown-menu-content`, `dropdown-menu-group`, `dropdown-menu-label`, `dropdown-menu-item`, `dropdown-menu-checkbox-item`, `dropdown-menu-radio-group`, `dropdown-menu-radio-item`, `dropdown-menu-separator`, `dropdown-menu-shortcut`, `dropdown-menu-sub`, `dropdown-menu-sub-trigger`, `dropdown-menu-sub-content`
- **Pattern:** forwardRef (all sub-components)
- **Token CSS:** --

#### ContextMenu (`context-menu.tsx`)
- **Exports:** `ContextMenu`, `ContextMenuTrigger`, `ContextMenuContent`, `ContextMenuItem`, `ContextMenuCheckboxItem`, `ContextMenuRadioItem`, `ContextMenuLabel`, `ContextMenuSeparator`, `ContextMenuShortcut`, `ContextMenuGroup`, `ContextMenuPortal`, `ContextMenuSub`, `ContextMenuSubContent`, `ContextMenuSubTrigger`, `ContextMenuRadioGroup`
- **Radix:** `@radix-ui/react-context-menu`
- **CVA variants:** none
- **data-slot:** `context-menu`, `context-menu-trigger`, `context-menu-group`, `context-menu-portal`, `context-menu-sub`, `context-menu-radio-group`, `context-menu-sub-trigger`, `context-menu-sub-content`, `context-menu-content`, `context-menu-item`, `context-menu-checkbox-item`, `context-menu-radio-item`, `context-menu-label`, `context-menu-separator`, `context-menu-shortcut`
- **Pattern:** function
- **Token CSS:** --

#### Menubar (`menubar.tsx`)
- **Exports:** `Menubar`, `MenubarPortal`, `MenubarMenu`, `MenubarTrigger`, `MenubarContent`, `MenubarGroup`, `MenubarSeparator`, `MenubarLabel`, `MenubarItem`, `MenubarShortcut`, `MenubarCheckboxItem`, `MenubarRadioGroup`, `MenubarRadioItem`, `MenubarSub`, `MenubarSubTrigger`, `MenubarSubContent`
- **Radix:** `@radix-ui/react-menubar`
- **CVA variants:** none
- **data-slot:** `menubar`, `menubar-menu`, `menubar-group`, `menubar-portal`, `menubar-radio-group`, `menubar-trigger`, `menubar-content`, `menubar-item`, `menubar-checkbox-item`, `menubar-radio-item`, `menubar-label`, `menubar-separator`, `menubar-shortcut`, `menubar-sub`, `menubar-sub-trigger`, `menubar-sub-content`
- **Pattern:** function
- **Token CSS:** --

#### NavigationMenu (`navigation-menu.tsx`)
- **Exports:** `NavigationMenu`, `NavigationMenuList`, `NavigationMenuItem`, `NavigationMenuContent`, `NavigationMenuTrigger`, `NavigationMenuLink`, `NavigationMenuIndicator`, `NavigationMenuViewport`, `navigationMenuTriggerStyle`
- **Radix:** `@radix-ui/react-navigation-menu`
- **CVA variants:** `navigationMenuTriggerStyle` (cva, no variants -- single base style)
- **data-slot:** `navigation-menu`, `navigation-menu-list`, `navigation-menu-item`, `navigation-menu-trigger`, `navigation-menu-content`, `navigation-menu-viewport`, `navigation-menu-link`, `navigation-menu-indicator`
- **Pattern:** function
- **Token CSS:** --

#### Command (`command.tsx`)
- **Exports:** `Command`, `CommandDialog`, `CommandInput`, `CommandList`, `CommandEmpty`, `CommandGroup`, `CommandItem`, `CommandShortcut`, `CommandSeparator`
- **Radix:** none (uses Dialog internally)
- **External deps:** `cmdk` (Command primitive)
- **CVA variants:** none
- **data-slot:** `command`, `command-input-wrapper`, `command-input`, `command-list`, `command-empty`, `command-group`, `command-separator`, `command-item`, `command-shortcut`
- **Pattern:** function
- **Token CSS:** --

---

### Display Components

#### Avatar (`avatar.tsx`)
- **Exports:** `Avatar`, `AvatarImage`, `AvatarFallback`
- **Radix:** `@radix-ui/react-avatar`
- **CVA variants:** none
- **data-slot:** `avatar`, `avatar-image`, `avatar-fallback`
- **Pattern:** function
- **Token CSS:** --

#### Breadcrumb (`breadcrumb.tsx`)
- **Exports:** `Breadcrumb`, `BreadcrumbList`, `BreadcrumbItem`, `BreadcrumbLink`, `BreadcrumbPage`, `BreadcrumbSeparator`, `BreadcrumbEllipsis`
- **Radix:** `@radix-ui/react-slot` (asChild in BreadcrumbLink)
- **CVA variants:** none
- **data-slot:** `breadcrumb`, `breadcrumb-list`, `breadcrumb-item`, `breadcrumb-link`, `breadcrumb-page`, `breadcrumb-separator`, `breadcrumb-ellipsis`
- **Pattern:** function
- **Token CSS:** --

#### Carousel (`carousel.tsx`)
- **Exports:** `Carousel`, `CarouselContent`, `CarouselItem`, `CarouselPrevious`, `CarouselNext`, `CarouselApi` (type)
- **Radix:** none
- **External deps:** `embla-carousel-react` (useEmblaCarousel)
- **CVA variants:** none
- **data-slot:** `carousel`, `carousel-content`, `carousel-item`, `carousel-previous`, `carousel-next`
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Exposes `useCarousel` hook internally. Supports horizontal/vertical orientation.

#### Chart (`chart.tsx`)
- **Exports:** `ChartContainer`, `ChartTooltip`, `ChartTooltipContent`, `ChartLegend`, `ChartLegendContent`, `ChartStyle`
- **Radix:** none
- **External deps:** `recharts` (ResponsiveContainer, Tooltip, Legend)
- **CVA variants:** none
- **data-slot:** `chart`
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Uses `ChartConfig` type for theming. Injects `<style>` tag with CSS custom properties per chart.

#### Pagination (`pagination.tsx`)
- **Exports:** `Pagination`, `PaginationContent`, `PaginationLink`, `PaginationItem`, `PaginationPrevious`, `PaginationNext`, `PaginationEllipsis`
- **Radix:** none
- **CVA variants:** none (uses `buttonVariants` from Button)
- **data-slot:** `pagination`, `pagination-content`, `pagination-item`, `pagination-link`, `pagination-ellipsis`
- **Pattern:** function
- **Token CSS:** --

#### VisuallyHidden (`visually-hidden.tsx`)
- **Exports:** `VisuallyHidden`
- **Radix:** `@radix-ui/react-visually-hidden`
- **CVA variants:** none
- **data-slot:** none
- **Pattern:** const alias (re-export of primitive)
- **Token CSS:** --

---

### Custom Components (non-shadcn)

#### ItemList (`item-list.tsx`)
- **Exports:** `ItemList`, `ItemRow`, `ItemRowDetail`
- **Radix:** `@radix-ui/react-accordion` (ItemList = AccordionPrimitive.Root, ItemRow = Item+Header+Trigger+Content)
- **CVA variants:** none
- **data-slot:** `item-list`, `item-row`, `item-row-trigger`, `item-row-content`, `item-row-detail`
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Generic expandable list with composable slots (icon / title / meta / subtitle / children). Used for audit events, jobs falhando, members, tenants. `type="multiple"` by default — múltiplos rows abertos simultaneamente. Subtitle em `font-mono` `text-[10px]`; ItemRowDetail é um `<pre>` indentado (`ml-10`) que alinha com o início do title (depois do chevron+ícone).

#### SegmentedControl (`segmented-control.tsx`)
- **Exports:** `SegmentedControl`, `SegmentedControlOption` (interface), `SegmentedControlProps` (interface)
- **Radix:** none
- **External deps:** `motion/react` (motion, AnimatePresence)
- **CVA variants:** none
- **data-slot:** none
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Animated pill selector with layoutId. Supports per-option `activeColor` and `activeBg`. Icon + label expand/collapse animation.

#### FacetedFilter (`faceted-filter.tsx`)
- **Exports:** `FacetedFilter`
- **Radix:** none (uses Popover + Command internally)
- **CVA variants:** none
- **data-slot:** none (composed from other components)
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Composite component using Popover, Command, Badge, Button, Separator. Accepts `options`, `selectedValues` (Set), `onSelect`, `onClear`.

#### ShineBorder (`shine-border.tsx`)
- **Exports:** `ShineBorder`
- **Radix:** none
- **CVA variants:** none
- **data-slot:** none
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Decorative animated border effect. Configurable `borderWidth`, `duration`, `shineColor`. Uses CSS mask-composite for border-only gradient.

#### TagsInput (`tags-input.tsx`)
- **Exports:** `TagsInput`
- **Radix:** none
- **CVA variants:** none
- **data-slot:** none
- **Pattern:** function
- **Token CSS:** --
- **Notes:** Pill-style tag input. Supports `splitChars` (default: comma, space), `maxTags`, `allowDuplicates`, paste handling. Mantine-inspired styling.

#### Heading (`heading.tsx`)
- **Exports:** `Heading`, `headingVariants`
- **Radix:** none
- **CVA variants:**
  - `variant`: h1, h2, h3, h4
  - `weight`: semibold, medium, regular
- **data-slot:** none
- **Pattern:** forwardRef
- **Token CSS:** --
- **Notes:** Uses `font-dm-sans` and custom `--text-h1`..`--text-h4` CSS properties. `as` prop allows rendering as any heading element or `span`.

---

### Hook

#### useIsMobile (`use-mobile.ts`)
- **Exports:** `useIsMobile`
- **Description:** Returns `boolean` based on `window.innerWidth < 768`. Uses `matchMedia` listener. Used internally by Sidebar.

---

## External Dependencies Map

| Dependency | Components |
|------------|-----------|
| `@radix-ui/react-accordion` | Accordion, ItemList |
| `@radix-ui/react-alert-dialog` | AlertDialog |
| `@radix-ui/react-aspect-ratio` | AspectRatio |
| `@radix-ui/react-avatar` | Avatar |
| `@radix-ui/react-checkbox` | Checkbox |
| `@radix-ui/react-collapsible` | Collapsible |
| `@radix-ui/react-context-menu` | ContextMenu |
| `@radix-ui/react-dialog` | Dialog, Sheet |
| `@radix-ui/react-dropdown-menu` | DropdownMenu |
| `@radix-ui/react-hover-card` | HoverCard |
| `@radix-ui/react-label` | Label, Form |
| `@radix-ui/react-menubar` | Menubar |
| `@radix-ui/react-navigation-menu` | NavigationMenu |
| `@radix-ui/react-popover` | Popover |
| `@radix-ui/react-progress` | Progress |
| `@radix-ui/react-radio-group` | RadioGroup |
| `@radix-ui/react-scroll-area` | ScrollArea |
| `@radix-ui/react-select` | Select |
| `@radix-ui/react-separator` | Separator |
| `@radix-ui/react-slider` | Slider |
| `@radix-ui/react-slot` | Badge, Breadcrumb, Button, Form, Sidebar |
| `@radix-ui/react-switch` | Switch |
| `@radix-ui/react-tabs` | Tabs |
| `@radix-ui/react-toggle` | Toggle |
| `@radix-ui/react-toggle-group` | ToggleGroup |
| `@radix-ui/react-tooltip` | Tooltip |
| `@radix-ui/react-visually-hidden` | VisuallyHidden |
| `cmdk` | Command |
| `embla-carousel-react` | Carousel |
| `input-otp` | InputOTP |
| `motion/react` | SegmentedControl |
| `react-day-picker` | Calendar |
| `react-hook-form` | Form |
| `react-resizable-panels` | Resizable |
| `recharts` | Chart |
| `vaul` | Drawer |

---

## CVA Variants Summary

Components that define CVA variant systems:

| Component | Variant Fn | variant values | size values |
|-----------|-----------|---------------|------------|
| Alert | `alertVariants` | default, destructive, error, success, warning, info | -- |
| Badge | `badgeVariants` | default, secondary, destructive, outline, ghost | -- |
| Button | `buttonVariants` | default, destructive, outline, secondary, ghost, link, dashed, loading, active, nav | default, sm, lg, icon |
| Heading | `headingVariants` | h1, h2, h3, h4 | -- (weight: semibold, medium, regular) |
| NavigationMenu | `navigationMenuTriggerStyle` | (base style only) | -- |
| Sidebar | `sidebarMenuButtonVariants` | default, outline | default, sm, lg |
| Tabs | `tabsListVariants` | default, button, line | lg, md, sm, xs |
| Tabs | `tabsTriggerVariants` | default, button, line | lg, md, sm, xs |
| Tabs | `tabsContentVariants` | default | -- |
| Toggle | `toggleVariants` | default, outline | default, sm, lg |

---

## Pattern Distribution

| Pattern | Count | Components |
|---------|-------|-----------|
| **function** | 34 | Accordion, Alert, AspectRatio, Avatar, Badge, Breadcrumb, Calendar, Carousel, Chart, Checkbox, Collapsible, Command, ContextMenu, Drawer, FacetedFilter, HoverCard, InputOTP, Label, Menubar, NavigationMenu, Pagination, Progress, RadioGroup, Resizable, SegmentedControl, Select, Separator, Sidebar, Skeleton, Slider, Switch, Tabs, TagsInput, Toggle, ToggleGroup |
| **forwardRef** | 8 | Button, Dialog, DropdownMenu, Heading, Input, Popover, ScrollArea, Sheet, Textarea |
| **mixed** | 4 | AlertDialog, Form, Table, Tooltip |
| **const alias** | 1 | VisuallyHidden |
| **hook** | 1 | use-mobile |

> **Note:** "mixed" means the file uses both `function` declarations and `React.forwardRef` for different sub-components.

---

## data-slot Coverage

48 out of 51 `.tsx` components use `data-slot` attributes. The 3 that do **not** are:

1. **SegmentedControl** -- custom component, no data-slot
2. **FacetedFilter** -- composite component, delegates to child components
3. **TagsInput** -- custom component, no data-slot
4. **ShineBorder** -- decorative component, no data-slot
5. **VisuallyHidden** -- re-export, no data-slot added

All shadcn-based components consistently use `data-slot` for CSS targeting.

---

## Compound Patterns (`aira-ui/src/patterns/`)

Pre-built compositions of existing primitives. Exported from the barrel `@aira/ui` index.

| Pattern | File | Composes | Exports | Peer Deps |
|---------|------|----------|---------|-----------|
| **Combobox** | `combobox.tsx` | Command + Popover + Button | `Combobox`, `ComboboxOption` (type), `ComboboxProps` (type) | `cmdk` |
| **Data Table** | `data-table.tsx` | Table + Select + DropdownMenu + Button | `useDataTable`, `DataTable`, `DataTableColumnHeader`, `DataTablePagination`, `DataTableViewOptions` + types | `@tanstack/react-table` |
| **Date Picker** | `date-picker.tsx` | Calendar + Popover + Button | `DatePicker`, `DateRangePicker` + types | `react-day-picker`, `date-fns` |
| **Multi-Select** | `multi-select.tsx` | Command + Popover + Badge + Button | `MultiSelect`, `MultiSelectOption` (type), `MultiSelectProps` (type) | `cmdk` |
| **Command Palette** | `command-palette.tsx` | CommandDialog + CommandInput/List/Group/Item | `CommandPalette`, `useCommandPalette` + types | `cmdk` |

### Combobox (`patterns/combobox.tsx`)
- **Description:** Single-select searchable dropdown
- **Props:** `options` (array of `{value, label, disabled?}`), `value`, `onValueChange`, `placeholder`, `searchPlaceholder`, `emptyMessage`, `className`, `disabled`
- **Behavior:** Opens Command+Popover on click, filters options by typing, selects on click, toggles off on re-select
- **data-slot:** `combobox-trigger`

### Data Table (`patterns/data-table.tsx`)
- **Description:** Full-featured data table with sorting, filtering, pagination, row selection, and column visibility
- **Exports:**
  - `useDataTable(options)` — hook that creates a TanStack Table instance with all features enabled
  - `DataTable` — renders the table from a TanStack Table instance
  - `DataTableColumnHeader` — sortable column header with asc/desc/unsorted icons
  - `DataTablePagination` — page navigation + rows-per-page selector
  - `DataTableViewOptions` — dropdown to toggle column visibility
- **data-slot:** `data-table`, `data-table-column-header`, `data-table-pagination`, `data-table-view-options`

### Date Picker (`patterns/date-picker.tsx`)
- **Description:** Date selection with calendar popover
- **Variants:**
  - `DatePicker` — single date selection
  - `DateRangePicker` — date range with dual-month calendar (configurable via `numberOfMonths`)
- **Props:** `value`, `onValueChange`, `placeholder`, `dateFormat`, `className`, `disabled`
- **data-slot:** `date-picker-trigger`, `date-range-picker-trigger`

### Multi-Select (`patterns/multi-select.tsx`)
- **Description:** Multi-value searchable dropdown with badge pills
- **Props:** `options`, `value` (string[]), `onValueChange`, `placeholder`, `searchPlaceholder`, `emptyMessage`, `maxDisplayed` (default 3), `className`, `disabled`
- **Behavior:** Checkbox-style selection in dropdown, badges with X buttons to remove, "+N more" overflow indicator
- **data-slot:** `multi-select-trigger`

### Command Palette (`patterns/command-palette.tsx`)
- **Description:** Keyboard-activated command dialog (Ctrl+K / Cmd+K)
- **Exports:**
  - `useCommandPalette(options?)` — hook that manages open/close state with keyboard shortcut
  - `CommandPalette` — pre-built dialog accepting groups of typed command items
- **Props:** `open`, `onOpenChange`, `groups` (array of `{heading, items: [{id, label, icon?, shortcut?, onSelect, disabled?}]}`), `placeholder`, `emptyMessage`
