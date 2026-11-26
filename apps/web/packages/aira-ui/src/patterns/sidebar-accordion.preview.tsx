import { FileText, Image, Users } from "lucide-react";
import { Accordion } from "../components/accordion";
import { SidebarAccordionItem } from "../patterns/sidebar-accordion";
import type { CatalogPreview } from "../lib/catalog-meta";

const preview: CatalogPreview = () => (
  <div className="w-64 border border-border rounded-lg bg-card p-3">
    <Accordion type="multiple" defaultValue={["docs"]}>
      <SidebarAccordionItem value="docs" icon={FileText} count={12} label="Documentos">
        <ul className="text-tiny text-muted-foreground flex flex-col gap-1 pl-5">
          <li>Briefing inicial.pdf</li>
          <li>Pesquisa-quali-v3.md</li>
          <li>Personas-snapshot.json</li>
        </ul>
      </SidebarAccordionItem>
      <SidebarAccordionItem value="images" icon={Image} count={4} label="Imagens">
        <p className="text-tiny text-muted-foreground pl-5">Mockups, screenshots e assets.</p>
      </SidebarAccordionItem>
      <SidebarAccordionItem value="members" icon={Users} count={8} label="Membros">
        <p className="text-tiny text-muted-foreground pl-5">Lista de membros do workspace.</p>
      </SidebarAccordionItem>
    </Accordion>
  </div>
);

export default preview;
