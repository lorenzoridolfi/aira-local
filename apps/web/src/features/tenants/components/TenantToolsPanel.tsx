/**
 * TenantToolsPanel — drill-in MJV→cliente: habilitação de tools
 * (toggles persistidos em `Tenant.tools_enabled`).
 *
 * O painel lista TODAS as tools (spec `ferramentas-so-no-tenant`, D-2): o plano
 * não tem ferramentas nem é teto do tenant. O `tools_enabled` é o que decide o
 * menu e as áreas do cliente, e gravá-lo não mexe nas flags dos membros.
 */

// A Pesquisa Quali tem card aqui e só aqui: é recurso de Personas
// (`RECURSO_META`), que só o mjv-admin liga e desliga, e desligada ela
// desabilita os botões de pesquisa em vez de sumir.

import { Fragment } from "react";
import { CardItemToggle } from "@aira/ui/components/card-item-toggle";
import { LayoutGrid } from "@aira/ui/components/layout-grid";
import { RECURSO_META, resolveToolsEnabled, TOOL_META } from "../tools-meta";
import type { Tenant, TenantToolsEnabled, TenantUpdate } from "../types";

interface Props {
  tenant: Tenant;
  onUpdate: (patch: TenantUpdate) => Promise<unknown> | unknown;
}

export function TenantToolsPanel({ tenant, onUpdate }: Props) {
  const toolsEnabled = resolveToolsEnabled(tenant.tools_enabled);

  const handleToggle = (key: keyof TenantToolsEnabled, next: boolean) => {
    // O patch leva as TRÊS chaves, com o valor que o admin escolheu — sem teto.
    const tools_enabled = { ...toolsEnabled, [key]: next };

    // onUpdate pode ser síncrono ou assíncrono (`Promise<unknown> | unknown`).
    // Promise.resolve normaliza os dois casos e o .catch consome a rejeição —
    // quem persiste (TenantsProvider.update) já exibe o toast de erro e re-lança,
    // então aqui basta não deixar a rejeição escapar como unhandled.
    Promise.resolve(onUpdate({ tools_enabled })).catch(() => {
      /* erro já reportado pelo caller que persiste */
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <LayoutGrid cols={4} gap="sm">
        {TOOL_META.map(({ key, label, icon }) => (
          <Fragment key={key}>
            <CardItemToggle
              size="xs"
              title={label}
              icon={icon}
              checked={toolsEnabled[key]}
              onCheckedChange={(next) => handleToggle(key, next)}
            />
            {/* Cada recurso vem logo depois da tool que o contém. O interruptor é sempre do mjv-admin, mesmo
                com a tool desligada: ele mostra e grava o valor do PRÓPRIO
                recurso. Quem impede o usuário de usar a Quali sem Personas é a
                sessão (`resolveUserFeatureFlags` só a entrega ligada junto com
                Personas) e o guard da área, não este card. */}
            {RECURSO_META.filter(({ dentroDe }) => dentroDe === key).map((recurso) => (
              <CardItemToggle
                key={recurso.key}
                size="xs"
                title={recurso.label}
                icon={recurso.icon}
                checked={toolsEnabled[recurso.key] !== false}
                onCheckedChange={(next) => handleToggle(recurso.key, next)}
              />
            ))}
          </Fragment>
        ))}
      </LayoutGrid>
    </div>
  );
}
