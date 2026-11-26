import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@aira/ui/components/accordion";
import { LabeledProgress } from "@aira/ui/components/labeled-progress";
import { cn } from "@/lib/utils";
import type { Tenant, TenantToolsEnabled } from "../types";
import { resolveToolsEnabled } from "../tools-meta";
import { MOCK_TENANTS_USAGE } from "@/mocks/tenants-usage-mock-data";

interface Props {
  tenant: Tenant;
  overrideData?: {
    consumed: number;
    limit: number;
    breakdown?: {
      chat: number;
      personasSinteticas: number;
      pesquisaQuali: number;
      airaInsights: number;
      radarTrends: number;
      aiSquad: number;
    };
  };
}

const NUMBER = new Intl.NumberFormat("pt-BR");

/* Dois eixos diferentes na mesma linha:
   - `breakdownKey` é o CONTADOR de consumo, e Personas e Quali seguem medidas em
     separado (`ai_tokens_breakdown`);
   - `toolKey` é a TOOL que governa o acesso, e as duas viraram uma só.
   Enquanto era uma chave só para os dois papéis, unificar a tool quebrava o
   detalhamento do consumo. */
const BREAKDOWN_TOOLS: Array<{
  breakdownKey: string;
  toolKey: keyof TenantToolsEnabled;
  label: string;
}> = [
  { breakdownKey: "personas_sinteticas", toolKey: "personas_sinteticas", label: "Personas sintéticas" },
  { breakdownKey: "pesquisa_quali", toolKey: "personas_sinteticas", label: "Pesquisa Quali" },
  { breakdownKey: "ai_squad", toolKey: "ai_squad", label: "AI Squad" },
];

function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(0)}k`;
  return NUMBER.format(n);
}

export function TenantTokensPanel({ tenant, overrideData }: Props) {
  const usage = MOCK_TENANTS_USAGE.find((u) => u.tenant_id === tenant.id);
  const toolsEnabled = resolveToolsEnabled(tenant.tools_enabled);
  const consumed = overrideData ? overrideData.consumed : (usage?.ai_tokens_consumed ?? 0);
  const limit = overrideData ? overrideData.limit : (usage?.ai_tokens_limit ?? 0);
  const pct = limit > 0 ? Math.min(100, (consumed / limit) * 100) : 0;
  const breakdown = overrideData ? overrideData.breakdown : usage?.ai_tokens_breakdown;

  return (
    <Accordion type="single" collapsible size="sm">
      <AccordionItem value="tokens" variant="card">
        <AccordionTrigger className="font-normal">
          <LabeledProgress
            className="min-w-0 flex-1"
            label="Uso geral de tokens"
            value={pct}
            meta={`${formatTokens(consumed)} / ${formatTokens(limit)} · ${pct.toFixed(0)}%`}
            metaClassName="font-normal"
          />
        </AccordionTrigger>
        <AccordionContent>
          {breakdown && (
            <div className="flex flex-col gap-2.5">
                {(() => {
                  const normalizedBreakdown = overrideData?.breakdown
                    ? {
                        chat: overrideData.breakdown.chat,
                        personas_sinteticas: overrideData.breakdown.personasSinteticas,
                        pesquisa_quali: overrideData.breakdown.pesquisaQuali,
                        aira_insights: overrideData.breakdown.airaInsights,
                        radar_trends: overrideData.breakdown.radarTrends,
                        ai_squad: overrideData.breakdown.aiSquad,
                      }
                    : breakdown;
                  const chatPct = limit > 0 ? Math.min(100, (normalizedBreakdown.chat / limit) * 100) : 0;
                  return (
                    <>
                      <LabeledProgress
                        className="gap-1"
                        labelClassName="text-[11px] font-normal"
                        label="Chat"
                        value={chatPct}
                        meta={`${formatTokens(normalizedBreakdown.chat)} · ${chatPct.toFixed(1)}%`}
                        progressClassName="h-1"
                      />
                      {BREAKDOWN_TOOLS.map(({ breakdownKey, toolKey, label }) => {
                        // `?? 0`: o mock local (sem override) não tem todas as chaves.
                        const value = (normalizedBreakdown as Record<string, number | undefined>)[breakdownKey] ?? 0;
                        const toolPct = limit > 0 ? Math.min(100, (value / limit) * 100) : 0;
                        const isOn = toolsEnabled[toolKey];
                        return (
                          <LabeledProgress
                            key={breakdownKey}
                            className="gap-1"
                            labelClassName="text-[11px] font-normal"
                            label={label}
                            value={toolPct}
                            meta={`${formatTokens(value)} · ${toolPct.toFixed(1)}%`}
                            progressClassName={cn(
                              "h-1",
                              !isOn &&
                                "bg-muted [&>[data-slot=progress-indicator]]:bg-muted-foreground/40",
                            )}
                          />
                        );
                      })}
                    </>
                  );
                })()}
            </div>
          )}
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
