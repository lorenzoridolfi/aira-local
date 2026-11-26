import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { UsageTable } from "./UsageTable";
import type { TenantUsageListRow } from "@/features/admin/types/tenant-usage";
import type { Plan } from "@/features/settings/lib/plans-services-storage";

// Tabela puro-props: recebe linhas, planos e handlers do UsoGlobalView. Sem I/O.

function makeRow(over: Partial<TenantUsageListRow> = {}): TenantUsageListRow {
  return {
    tenant_id: "t1",
    tenant_name: "Banco Itaú",
    status: "ativo",
    plan_id: "m",
    members_used: 8,
    seats_limit: 10,
    health_score: 90,
    ai_cost_brl: 1200,
    margin_brl: 800,
    ai_tokens_consumed: 1234567,
    storage_used_gb: 12.34,
    storage_limit_gb: 500,
    payment_status: "ok",
    next_renewal_at: "2026-09-01T00:00:00.000Z",
    ...over,
  };
}

const plans: Plan[] = [
  {
    id: "m",
    title: "Médio",
    assentos: 10,
    tokens: 100,
    storage: 500,
    monthlyPrice: 0,
    yearlyPrice: 0,
    active: true,
  },
];

function renderTabela(over: Partial<Parameters<typeof UsageTable>[0]> = {}) {
  const onRowClick = vi.fn();
  const onSortChange = vi.fn();
  render(
    <UsageTable
      rows={[makeRow()]}
      plans={plans}
      onRowClick={onRowClick}
      sort="ai_cost_brl"
      dir="desc"
      onSortChange={onSortChange}
      {...over}
    />,
  );
  return { onRowClick, onSortChange };
}

describe("UsageTable — badge de plano", () => {
  it("cliente ativo mostra o TÍTULO customizado do plano, em minúsculas", () => {
    renderTabela();
    // plan_id 'm' resolve para o título "Médio" definido em Planos & serviços.
    expect(screen.getByText("médio")).toBeInTheDocument();
  });

  it("cai no plan_id quando o plano não está na lista", () => {
    renderTabela({ rows: [makeRow({ plan_id: "g" })], plans });
    expect(screen.getByText("g")).toBeInTheDocument();
  });

  it("cliente em trial mostra o status, não o plano", () => {
    renderTabela({ rows: [makeRow({ status: "trial" })] });
    expect(screen.getByText("trial")).toBeInTheDocument();
    expect(screen.queryByText("médio")).not.toBeInTheDocument();
  });

  it("cliente pausado mostra o status", () => {
    renderTabela({ rows: [makeRow({ status: "pausado" })] });
    expect(screen.getByText("pausado")).toBeInTheDocument();
  });
});

describe("UsageTable — linha", () => {
  it("mostra nome, membros sobre assentos e valores formatados em BRL", () => {
    renderTabela();
    expect(screen.getByText("Banco Itaú")).toBeInTheDocument();
    expect(screen.getByText("8/10")).toBeInTheDocument();
    // BRL sem casas decimais (maximumFractionDigits: 0).
    expect(screen.getAllByText(/R\$\s*1\.200/).length).toBeGreaterThan(0);
  });

  it("deriva as iniciais do avatar das duas primeiras palavras do nome", () => {
    renderTabela({ rows: [makeRow({ tenant_name: "Banco do Brasil S.A." })] });
    expect(screen.getByText("BD")).toBeInTheDocument();
  });

  it("nome de uma palavra só rende uma inicial", () => {
    renderTabela({ rows: [makeRow({ tenant_name: "Nubank" })] });
    expect(screen.getByText("N")).toBeInTheDocument();
  });

  it("alerta de margem negativa aparece fora de trial", async () => {
    const user = userEvent.setup();
    renderTabela({ rows: [makeRow({ margin_brl: -500, status: "ativo" })] });

    // ⚠️ O Radix só monta o conteúdo do Tooltip quando ele abre — asserir o
    // texto direto no DOM falha mesmo com o gatilho presente. O observável é o
    // hover.
    // Escopado à LINHA: com um único cliente, o total do rodapé exibe o mesmo
    // "-R$ 500", e uma busca global casaria com os dois.
    const linha = screen.getByText("Banco Itaú").closest("tr")!;
    const celulaMargem = within(linha).getByText("-R$ 500").closest("td")!;
    const gatilho = celulaMargem.querySelector("svg")!;
    await user.hover(gatilho);

    // `findAllBy`: o Radix monta o conteúdo do tooltip DUAS vezes — a versão
    // visível e uma cópia para leitor de tela. `findByText` falha com
    // "multiple elements".
    expect(await screen.findAllByText("Margem negativa fora de trial")).not.toHaveLength(0);
  });

  it("margem negativa EM trial não alerta — é o esperado sem MRR", () => {
    renderTabela({ rows: [makeRow({ margin_brl: -500, status: "trial" })] });

    // Sem gatilho nenhum na célula: não há ícone de alerta para passar o mouse.
    const linha = screen.getByText("Banco Itaú").closest("tr")!;
    const celulaMargem = within(linha).getByText("-R$ 500").closest("td")!;
    expect(celulaMargem.querySelector("svg")).toBeNull();
  });
});

describe("UsageTable — ordenação", () => {
  it("só as colunas de triagem são clicáveis", async () => {
    const user = userEvent.setup();
    const { onSortChange } = renderTabela();

    await user.click(screen.getByText("Health"));
    await user.click(screen.getByText("Custo IA"));
    await user.click(screen.getByText("Margem"));
    expect(onSortChange).toHaveBeenCalledTimes(3);
    expect(onSortChange).toHaveBeenNthCalledWith(1, "health_score");
    expect(onSortChange).toHaveBeenNthCalledWith(2, "ai_cost_brl");
    expect(onSortChange).toHaveBeenNthCalledWith(3, "margin_brl");

    // Cliente, Plano e Membros são read-only.
    await user.click(screen.getByText("Cliente"));
    await user.click(screen.getByText("Plano"));
    await user.click(screen.getByText("Membros"));
    expect(onSortChange).toHaveBeenCalledTimes(3);
  });
});

describe("UsageTable — expandir linha", () => {
  it("clicar na linha revela os detalhes e clicar de novo os esconde", async () => {
    const user = userEvent.setup();
    renderTabela();

    expect(screen.queryByText("Tokens consumidos")).not.toBeInTheDocument();

    await user.click(screen.getByText("Banco Itaú"));
    expect(screen.getByText("Tokens consumidos")).toBeInTheDocument();

    await user.click(screen.getByText("Banco Itaú"));
    expect(screen.queryByText("Tokens consumidos")).not.toBeInTheDocument();
  });

  it("abrir outra linha fecha a anterior — só uma expandida por vez", async () => {
    const user = userEvent.setup();
    renderTabela({
      rows: [makeRow(), makeRow({ tenant_id: "t2", tenant_name: "Bradesco" })],
    });

    await user.click(screen.getByText("Banco Itaú"));
    expect(screen.getAllByText("Tokens consumidos")).toHaveLength(1);

    await user.click(screen.getByText("Bradesco"));
    expect(screen.getAllByText("Tokens consumidos")).toHaveLength(1);
  });

  it("detalhe formata tokens, storage e pagamento", async () => {
    const user = userEvent.setup();
    renderTabela();

    await user.click(screen.getByText("Banco Itaú"));

    expect(screen.getByText("1.234.567")).toBeInTheDocument();
    expect(screen.getByText("12.3 / 500 GB")).toBeInTheDocument();
    expect(screen.getByText("em dia")).toBeInTheDocument();
  });

  it("cada status de pagamento tem seu rótulo", async () => {
    const user = userEvent.setup();
    renderTabela({ rows: [makeRow({ payment_status: "card_declined" })] });

    await user.click(screen.getByText("Banco Itaú"));
    expect(screen.getByText("cartão recusado")).toBeInTheDocument();
  });

  it("sem próxima renovação mostra travessão", async () => {
    const user = userEvent.setup();
    renderTabela({ rows: [makeRow({ next_renewal_at: null })] });

    await user.click(screen.getByText("Banco Itaú"));
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});

describe("UsageTable — atalho de drill-in", () => {
  it("abre o cliente sem expandir a linha", async () => {
    const user = userEvent.setup();
    const { onRowClick } = renderTabela();

    await user.click(screen.getByRole("button", { name: "Abrir Banco Itaú" }));

    expect(onRowClick).toHaveBeenCalledWith("t1");
    // stopPropagation: o clique no botão não pode disparar o accordion do <tr>.
    expect(screen.queryByText("Tokens consumidos")).not.toBeInTheDocument();
  });
});

describe("UsageTable — totais do rodapé", () => {
  it("soma custo de IA e margem da página", () => {
    renderTabela({
      rows: [
        makeRow({ ai_cost_brl: 1000, margin_brl: 500 }),
        makeRow({ tenant_id: "t2", ai_cost_brl: 2000, margin_brl: 300 }),
      ],
    });

    const rodape = screen.getByText("Total (página)").closest("tr")!;
    expect(within(rodape).getByText(/R\$\s*3\.000/)).toBeInTheDocument();
    expect(within(rodape).getByText(/R\$\s*800/)).toBeInTheDocument();
  });

  it("não renderiza rodapé sem linhas", () => {
    renderTabela({ rows: [] });
    expect(screen.queryByText("Total (página)")).not.toBeInTheDocument();
  });
});
