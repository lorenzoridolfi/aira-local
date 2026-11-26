import { Card } from "@aira/ui/components/card";
import { LabeledProgress } from "@aira/ui/components/labeled-progress";
import type { Tenant } from "../types";
import { MOCK_TENANTS_USAGE } from "@/mocks/tenants-usage-mock-data";

interface Props {
  tenant: Tenant;
  overrideData?: { usedGb: number; limitGb: number };
}

const STORAGE_DEFAULT_GB = 15;

export function TenantStoragePanel({ tenant, overrideData }: Props) {
  const usage = overrideData ? null : MOCK_TENANTS_USAGE.find((u) => u.tenant_id === tenant.id);
  const limit = overrideData?.limitGb ?? tenant.storage_gb_limit ?? STORAGE_DEFAULT_GB;
  const used = overrideData?.usedGb ?? usage?.storage_used_gb ?? 0;
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;

  return (
    <Card className="rounded-lg gap-0 px-2.5 py-2">
      <LabeledProgress
        label="Armazenamento"
        value={pct}
        meta={`${used.toFixed(1)} / ${limit} GB · ${pct.toFixed(0)}%`}
      />
    </Card>
  );
}
