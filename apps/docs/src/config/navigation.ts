export interface NavItem {
  title: string;
  href: string;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const staticNav: NavGroup[] = [
  {
    title: "Getting Started",
    items: [
      { title: "Introduction", href: "/docs" },
      { title: "Installation", href: "/docs/installation" },
    ],
  },
  {
    title: "Tokens",
    items: [
      { title: "Colors", href: "/docs/tokens/colors" },
      { title: "Typography", href: "/docs/tokens/typography" },
      { title: "Spacing", href: "/docs/tokens/spacing" },
      { title: "Radius", href: "/docs/tokens/radius" },
      { title: "Animations", href: "/docs/tokens/animations" },
    ],
  },
];

export const componentGroups: Record<string, string> = {
  button: "Form", "icon-button": "Form", input: "Form", textarea: "Form", checkbox: "Form",
  switch: "Form", select: "Form", "radio-group": "Form", slider: "Form",
  field: "Form", "input-group": "Form", "native-select": "Form",
  "input-otp": "Form", form: "Form", "tag-input": "Form", dropzone: "Form",
  badge: "Data Display", chip: "Data Display", card: "Data Display", table: "Data Display", "table-list": "Data Display",
  avatar: "Data Display", separator: "Data Display", skeleton: "Data Display",
  progress: "Data Display", kbd: "Data Display", chart: "Data Display",
  "list-item": "Data Display", "section-card": "Data Display",
  "feed-card": "Data Display", "labeled-progress": "Data Display",
  "metric-card": "Data Display",
  // Item family — chip/row/card de identidade ou coleção
  "item-list": "Item", "item-card": "Item", "avatar-item": "Item",
  alert: "Feedback", spinner: "Feedback", sonner: "Feedback", empty: "Feedback",
  "error-state": "Feedback", "error-boundary": "Feedback", "full-page-loader": "Feedback",
  banner: "Feedback",
  dialog: "Overlay", "alert-dialog": "Overlay", sheet: "Overlay",
  "dropdown-menu": "Overlay", popover: "Overlay", tooltip: "Overlay",
  drawer: "Overlay", "context-menu": "Overlay", "hover-card": "Overlay",
  menubar: "Overlay",
  tabs: "Navigation", accordion: "Navigation", breadcrumb: "Navigation",
  pagination: "Navigation", "navigation-menu": "Navigation",
  sidebar: "Navigation", "filter-toolbar": "Navigation", switcher: "Navigation",
  "button-group": "Layout", "scroll-area": "Layout", resizable: "Layout",
  collapsible: "Layout", "aspect-ratio": "Layout", "visually-hidden": "Layout",
  "layout-grid": "Layout",
  heading: "Typography", "typography-component": "Typography",
  "aira-logo": "Brand", "mjv-logo": "Brand", "shine-border": "Effects",
  "segmented-control": "Form", "card-item-toggle": "Form",
  "checkbox-accordion": "Form", "faceted-filter": "Form",
  "option-card": "Form",
  calendar: "Form", "date-picker": "Form",
  carousel: "Data Display", command: "Overlay",
  label: "Form", toggle: "Form", "toggle-group": "Form",
};

export const groupOrder: string[] = [
  "Form",
  "Data Display",
  "Item",
  "Feedback",
  "Overlay",
  "Navigation",
  "Layout",
  "Typography",
  "Brand",
  "Effects",
  "Other",
];
