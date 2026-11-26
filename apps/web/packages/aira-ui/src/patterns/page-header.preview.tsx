import { Avatar, AvatarFallback } from "../components/avatar";
import { Button } from "../components/button";
import { PageHeader } from "../patterns/page-header";
import type { CatalogPreview } from "../lib/catalog-meta";

const preview: CatalogPreview = () => (
  <div className="flex flex-col gap-8 w-full">
    <PageHeader title="Dashboard" />
    <PageHeader
      title="Settings"
      subtitle="Manage your workspace and team"
    />
    <PageHeader
      title="Members"
      subtitle="12 pessoas nesse workspace"
      actions={
        <>
          <Button variant="outline" size="sm">Import</Button>
          <Button size="sm">New member</Button>
        </>
      }
    />
    <PageHeader
      title="Ana Souza"
      subtitle="customer-admin · Aira"
      leading={
        <Avatar className="h-10 w-10">
          <AvatarFallback>AS</AvatarFallback>
        </Avatar>
      }
      actions={<Button size="sm">Editar perfil</Button>}
    />
  </div>
);

export default preview;
