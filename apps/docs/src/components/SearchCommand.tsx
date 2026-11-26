import { useEffect, useState } from "react";
import { Search, FileText, Package, Layers, Palette } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@aira/ui/components/dialog";
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandShortcut,
  CommandSeparator,
} from "@aira/ui/components/command";
import { registry } from "../lib/catalog-discovery";

type StaticPage = { id: string; name: string; route: string };

const pages: StaticPage[] = [
  { id: "home", name: "Início", route: "/" },
  { id: "docs", name: "Documentação", route: "/docs" },
  { id: "installation", name: "Instalação", route: "/docs/installation" },
];

const tokens: StaticPage[] = [
  { id: "colors", name: "Cores", route: "/docs/tokens/colors" },
  { id: "typography", name: "Tipografia", route: "/docs/tokens/typography" },
  { id: "spacing", name: "Espaçamento", route: "/docs/tokens/spacing" },
  { id: "radius", name: "Bordas", route: "/docs/tokens/radius" },
  { id: "animations", name: "Animações", route: "/docs/tokens/animations" },
];

export function SearchCommand() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const go = (route: string) => {
    setOpen(false);
    window.location.href = route;
  };

  const components = registry.filter((e) => e.category === "components");
  const patterns = registry.filter((e) => e.category === "patterns");

  return (
    <>
      <button
        type="button"
        aria-label="Pesquisar"
        onClick={() => setOpen(true)}
        className="inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] text-muted-foreground hover:text-foreground hover:bg-accent/10 transition-[color,background-color] outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <Search className="size-4" aria-hidden="true" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="overflow-hidden p-0 gap-0 border-border"
        >
          <DialogHeader className="sr-only">
            <DialogTitle>Pesquisar</DialogTitle>
            <DialogDescription>
              Pesquise por páginas, tokens, componentes e padrões
            </DialogDescription>
          </DialogHeader>
          <Command
            className={[
              "bg-popover text-popover-foreground flex w-full flex-col",
              "[&_[data-slot=command-input-wrapper]]:!h-auto [&_[data-slot=command-input-wrapper]]:!px-3 [&_[data-slot=command-input-wrapper]]:!py-2 [&_[data-slot=command-input-wrapper]]:border-b [&_[data-slot=command-input-wrapper]]:border-border",
              "[&_[cmdk-input]]:!h-auto [&_[cmdk-input]]:!py-0",
              "[&_[cmdk-group]]:!px-0",
              "[&_[cmdk-group-heading]]:!px-3 [&_[cmdk-group-heading]]:py-2 [&_[cmdk-group-heading]]:text-tiny [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-muted-foreground",
              "[&_[cmdk-item]]:!px-3 [&_[cmdk-item]]:py-2 [&_[cmdk-item]]:gap-2",
              "[&_[cmdk-separator]]:!bg-border [&_[cmdk-separator]]:mx-0",
            ].join(" ")}
          >
            <CommandInput placeholder="Pesquisar páginas, componentes, padrões..." />
            <CommandList className="px-0 py-1">
              <CommandEmpty>Nenhum resultado encontrado.</CommandEmpty>
              <CommandGroup heading="Páginas">
                {pages.map((p) => (
                  <CommandItem
                    key={p.id}
                    value={`page ${p.name}`}
                    onSelect={() => go(p.route)}
                  >
                    <FileText aria-hidden="true" />
                    {p.name}
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup heading="Tokens">
                {tokens.map((t) => (
                  <CommandItem
                    key={t.id}
                    value={`token ${t.name}`}
                    onSelect={() => go(t.route)}
                  >
                    <Palette aria-hidden="true" />
                    {t.name}
                  </CommandItem>
                ))}
              </CommandGroup>
              {components.length > 0 && (
                <>
                  <CommandSeparator />
                  <CommandGroup heading="Componentes">
                    {components.map((c) => (
                      <CommandItem
                        key={`c-${c.id}`}
                        value={`component ${c.name ?? c.id}`}
                        onSelect={() => go(c.route)}
                      >
                        <Package aria-hidden="true" />
                        {c.name ?? c.id}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              )}
              {patterns.length > 0 && (
                <>
                  <CommandSeparator />
                  <CommandGroup heading="Padrões">
                    {patterns.map((p) => (
                      <CommandItem
                        key={`p-${p.id}`}
                        value={`pattern ${p.name ?? p.id}`}
                        onSelect={() => go(p.route)}
                      >
                        <Layers aria-hidden="true" />
                        {p.name ?? p.id}
                      </CommandItem>
                    ))}
                  </CommandGroup>
                </>
              )}
            </CommandList>
          </Command>
          <div className="flex items-center justify-center gap-2 border-t border-border px-3 py-2 text-tiny text-muted-foreground">
            <span>Atalho</span>
            <CommandShortcut className="ml-0">⌘K</CommandShortcut>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
