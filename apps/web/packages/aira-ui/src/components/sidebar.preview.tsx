import { Fragment, useState, type ReactNode } from "react";
import {
  Check,
  ChevronRight,
  Copy,
  Home,
  Inbox,
  Search,
  Settings,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "../components/sidebar";
import type { CatalogPreview } from "../lib/catalog-meta";

function CopyVariantButton({ jsx }: { jsx: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    void navigator.clipboard.writeText(jsx);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copiar JSX: ${jsx}`}
      title={jsx}
      className="inline-flex items-center justify-center size-4 rounded text-muted-foreground/60 hover:text-foreground hover:bg-accent/20 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {copied ? (
        <Check aria-hidden="true" className="size-3 text-success" />
      ) : (
        <Copy aria-hidden="true" className="size-3" />
      )}
    </button>
  );
}

function Row({
  label,
  jsx,
  children,
  divider,
}: {
  label: string;
  jsx: string;
  children: ReactNode;
  divider?: boolean;
}) {
  return (
    <Fragment>
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-1 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex flex-col gap-3 ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const items = [
  { title: "home", url: "#", icon: Home },
  { title: "inbox", url: "#", icon: Inbox },
  { title: "search", url: "#", icon: Search },
  { title: "settings", url: "#", icon: Settings },
];

const preview: CatalogPreview = () => (
  <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full">
    <Row
      label="default"
      jsx={`<SidebarProvider><Sidebar><SidebarContent>menu</SidebarContent></Sidebar><main>content</main></SidebarProvider>`}
    >
      <div className="w-full max-w-2xl overflow-hidden rounded-lg border h-[280px]">
        <SidebarProvider defaultOpen className="min-h-0">
          <Sidebar collapsible="none" className="border-r">
            <SidebarHeader className="px-2 py-1 text-sm font-medium">
              aira
            </SidebarHeader>
            <SidebarContent>
              <SidebarGroup>
                <SidebarGroupLabel>application</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {items.map((item) => (
                      <SidebarMenuItem key={item.title}>
                        <SidebarMenuButton asChild>
                          <a href={item.url}>
                            <item.icon />
                            <span>{item.title}</span>
                          </a>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    ))}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            </SidebarContent>
          </Sidebar>
          <main className="flex flex-1 items-center justify-center gap-2 p-4 text-sm text-muted-foreground">
            <SidebarTrigger />
            <ChevronRight className="size-3 opacity-50" />
            <span>main content</span>
          </main>
        </SidebarProvider>
      </div>
    </Row>
  </div>
);

export default preview;
