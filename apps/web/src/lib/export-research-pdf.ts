import type { EntrevistaResultado, PersonaProfile } from "@/features/users/types";
import { generateAvatar } from "@/lib/avatar";
import { toast } from "sonner";

/* ── Shared context ───────────────────────────────────── */

export interface ResearchPDFContext {
  data: EntrevistaResultado;
  users: PersonaProfile[];
  reviewName?: string;
  template?: string;
  objetivo?: string;
  contextFileNames?: string[];
  groups?: { id: string; label: string }[];
  groupObjectives?: { groupId: string; objetivo: string; contextFileNames?: string[] }[];
}

/* ── Design tokens (mantem a paleta alinhada em todos os PDFs) ─── */

const ACCENT = "#7c3aed";
const INK = "#18181b";
const INK_MID = "#3f3f46";
const INK_SOFT = "#52525b";
const INK_MUTED = "#71717a";
const INK_FAINT = "#a1a1aa";
const LINE = "#e4e4e7";
const SURFACE = "#fafafa";
const CHIP_BG = "#f4f4f5";

/* ── Helpers ─────────────────────────────────────────── */

function esc(s: string) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function printHtml(title: string, bodyHtml: string) {
  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${esc(title)}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif;
      color: ${INK};
      padding: 48px 56px;
      max-width: 860px;
      margin: 0 auto;
      line-height: 1.5;
    }
    h1, h2, h3 { color: ${INK}; }
    .section { page-break-inside: avoid; }
    .page-break { page-break-before: always; }
    @media print {
      body { padding: 20px; }
      @page { margin: 18mm 14mm; size: A4; }
    }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
  const win = window.open("", "_blank");
  if (!win) {
    throw new Error("POPUP_BLOCKED");
  }
  win.document.write(html);
  win.document.close();
  setTimeout(() => win.print(), 500);
}

function buildSectionTitle(title: string, eyebrow?: string): string {
  return `
    <div class="section" style="margin:32px 0 16px;">
      ${eyebrow ? `<p style="font-size:10px;font-weight:600;color:${ACCENT};letter-spacing:0.08em;margin-bottom:6px;">${esc(eyebrow)}</p>` : ""}
      <div style="display:flex;align-items:baseline;gap:12px;">
        <h2 style="font-size:18px;font-weight:700;color:${INK};line-height:1.2;">${esc(title)}</h2>
        <div style="flex:1;height:1px;background:${LINE};"></div>
      </div>
    </div>`;
}

/**
 * Envolve uma operacao de export em try/catch com toasts padronizados.
 * Isola o caller de ter que repetir o boilerplate em cada funcao.
 */
function runExport(label: string, fn: () => void) {
  try {
    fn();
    toast.success("Download iniciado", { description: label });
  } catch (err) {
    const isPopupBlocked = err instanceof Error && err.message === "POPUP_BLOCKED";
    toast.error("Nao foi possivel exportar", {
      description: isPopupBlocked
        ? "O navegador bloqueou a janela de impressao. Habilite pop-ups para este site."
        : "Ocorreu um erro ao gerar o arquivo. Tente novamente.",
    });
  }
}

/* ── Cover ────────────────────────────────────────────── */

interface CoverStat { label: string; value: string | number }

function buildCoverHtml(
  ctx: ResearchPDFContext,
  subtitle: string,
  options?: { stats?: CoverStat[] },
) {
  const { data, reviewName, groups } = ctx;
  const title = reviewName?.trim() || data.nome;
  const date = new Date().toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const groupBadges = groups?.map((g) => g.label) ?? [];
  const stats = options?.stats ?? [
    { label: "Personas", value: data.stats.personas },
    { label: "Blocos", value: data.stats.blocos },
    { label: "Perguntas", value: data.stats.perguntas },
    { label: "Respostas", value: data.stats.respostas },
  ];

  const badgeChips = groupBadges.map((b) => `<span style="display:inline-block;background:${CHIP_BG};color:${INK_MID};border-radius:6px;padding:4px 10px;font-size:11px;font-weight:500;">${esc(b)}</span>`).join("");
  const badgesBlock = groupBadges.length > 0 ? `
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:14px;">
        ${badgeChips}
      </div>` : "";

  const statCells = stats.map((s) => `<div style="border:1px solid ${LINE};border-radius:10px;padding:14px;text-align:center;"><div style="font-size:20px;font-weight:700;color:${ACCENT};font-variant-numeric:tabular-nums;">${s.value}</div><div style="font-size:11px;color:${INK_MUTED};margin-top:2px;">${esc(s.label)}</div></div>`).join("");
  const statsBlock = stats.length > 0 ? `
    <div style="display:grid;grid-template-columns:repeat(${stats.length},1fr);gap:10px;margin:0 0 8px;">
      ${statCells}
    </div>` : "";

  return `
  <div style="border-top:3px solid ${ACCENT};padding-top:28px;margin-bottom:24px;">
    <p style="font-size:10px;font-weight:600;color:${ACCENT};letter-spacing:0.12em;">Flint · Pesquisa Quali</p>
    <h1 style="font-size:26px;font-weight:700;color:${INK};line-height:1.2;margin-top:8px;">${esc(title)}</h1>
    <p style="font-size:13px;color:${INK_MUTED};margin-top:6px;">${esc(subtitle)} · ${date}</p>
    ${badgesBlock}
  </div>
  ${statsBlock}`;
}

/* ── Objetivo card (matches GroupHeader "Objetivo" dropdown) ── */

function buildObjetivoCardHtml(template?: string, objetivo?: string, contextFileNames?: string[]): string {
  const blocks: string[] = [];
  if (template) {
    blocks.push(`
      <div>
        <p style="font-size:10px;font-weight:600;color:${INK_FAINT};letter-spacing:0.05em;margin-bottom:4px;">Tema</p>
        <p style="font-size:13px;color:${INK_MID};line-height:1.55;">${esc(template)}</p>
      </div>`);
  }
  if (objetivo?.trim()) {
    blocks.push(`
      <div>
        <p style="font-size:10px;font-weight:600;color:${INK_FAINT};letter-spacing:0.05em;margin-bottom:4px;">Objetivo</p>
        <p style="font-size:13px;color:${INK_MID};line-height:1.55;white-space:pre-line;">${esc(objetivo)}</p>
      </div>`);
  }
  if (contextFileNames && contextFileNames.length > 0) {
    blocks.push(`
      <div>
        <p style="font-size:10px;font-weight:600;color:${INK_FAINT};letter-spacing:0.05em;margin-bottom:4px;">Contexto</p>
        <div style="display:flex;flex-direction:column;gap:2px;">
          ${contextFileNames.map((n) => `<p style="font-size:13px;color:${INK_MID};">${esc(n)}</p>`).join("")}
        </div>
      </div>`);
  }
  if (blocks.length === 0) return "";
  return `
    <div class="section" style="border:1px solid ${LINE};border-radius:12px;padding:18px 22px;margin-bottom:16px;background:${SURFACE};display:flex;flex-direction:column;gap:12px;">
      ${blocks.join("")}
    </div>`;
}

/* ── Síntese (grupos + blocos) ────────────────────────── */

function buildSinteseHtml(ctx: ResearchPDFContext): string {
  const { data, groups, groupObjectives } = ctx;
  const perguntas = data.sintese_perguntas;

  const blocosHtml = data.blocos.map((bloco) => {
    const blocoPerguntas = perguntas.filter((sp) => sp.bloco === bloco.titulo);
    const citacoesHtml = bloco.citacoes.length > 0
      ? `<div style="border-left:2px solid ${LINE};padding-left:16px;margin-top:12px;">
          ${bloco.citacoes.map((c) => {
            const persona = data.personas.find((p) => p.persona_id === c.persona_id);
            const avatarUrl = persona
              ? generateAvatar({ seed: persona.nome, sexo: persona.info.genero as "Feminino" | "Masculino", idade: persona.info.idade })
              : "";
            return `<div style="display:flex;align-items:flex-start;gap:8px;margin-bottom:8px;">
              ${persona ? `<img src="${avatarUrl}" width="20" height="20" style="border-radius:50%;margin-top:2px;" />` : ""}
              <p style="font-size:11px;font-style:italic;color:${INK_SOFT};line-height:1.5;">"${esc(c.texto)}"</p>
            </div>`;
          }).join("")}
        </div>`
      : "";

    const perguntasHtml = blocoPerguntas.length > 0
      ? `<div style="background:${SURFACE};padding:14px 22px;border-top:1px solid ${LINE};margin-top:12px;border-radius:0 0 10px 10px;">
          <p style="font-size:10px;font-weight:600;color:${INK_FAINT};margin-bottom:10px;letter-spacing:0.04em;">Resumo por pergunta</p>
          ${blocoPerguntas.map((sp) => `
          <div style="background:white;border:1px solid ${LINE};border-radius:8px;padding:12px 16px;margin-bottom:8px;">
            <p style="font-size:11px;color:${INK_FAINT};font-style:italic;margin-bottom:4px;">"${esc(sp.pergunta)}"</p>
            <p style="font-size:13px;color:${INK_SOFT};line-height:1.55;">${esc(sp.sintese)}</p>
          </div>`).join("")}
        </div>`
      : "";

    return `
    <div class="section" style="border:1px solid ${LINE};border-radius:12px;overflow:hidden;margin-bottom:16px;">
      <div style="padding:18px 22px;">
        <p style="font-size:12px;font-weight:700;color:${ACCENT};letter-spacing:0.05em;margin-bottom:4px;">${esc(bloco.titulo)}</p>
        <p style="font-size:11px;color:${INK_FAINT};margin-bottom:10px;">${esc(bloco.subtitulo)}</p>
        <p style="font-size:13px;color:${INK_SOFT};line-height:1.65;white-space:pre-line;">${esc(bloco.texto)}</p>
        ${citacoesHtml}
      </div>
      ${perguntasHtml}
    </div>`;
  }).join("");

  const groupsHtml = groups && groups.length > 0
    ? groups.map((g) => {
        const obj = groupObjectives?.find((o) => o.groupId === g.id);
        return `
        <div class="section" style="border:1px solid ${LINE};border-radius:12px;padding:20px 22px;margin-bottom:16px;background:#ffffff;">
          <h3 style="font-size:16px;font-weight:600;color:${INK};margin-bottom:12px;">${esc(g.label)}</h3>
          ${buildObjetivoCardHtml(ctx.template, obj?.objetivo ?? ctx.objetivo, obj?.contextFileNames ?? ctx.contextFileNames)}
          ${blocosHtml}
        </div>`;
      }).join("")
    : blocosHtml;

  return `
  ${buildSectionTitle("Síntese", "Visão consolidada")}
  ${groupsHtml}`;
}

/* ── Dashboard (charts) ───────────────────────────────── */

const CHART_COLORS = ["#818cf8", "#5eead4", "#a78bfa", "#fcd34d", "#6366f1"];

function buildPieChartSVG(slices: { name: string; value: number; color: string }[], total: number): string {
  const cx = 100, cy = 100, r = 80, ir = 45;
  let startAngle = -Math.PI / 2;
  let paths = "";
  let legendItems = "";

  for (const slice of slices) {
    const pct = slice.value / total;
    const endAngle = startAngle + pct * 2 * Math.PI;
    const largeArc = pct > 0.5 ? 1 : 0;
    const x1o = cx + r * Math.cos(startAngle), y1o = cy + r * Math.sin(startAngle);
    const x2o = cx + r * Math.cos(endAngle), y2o = cy + r * Math.sin(endAngle);
    const x1i = cx + ir * Math.cos(endAngle), y1i = cy + ir * Math.sin(endAngle);
    const x2i = cx + ir * Math.cos(startAngle), y2i = cy + ir * Math.sin(startAngle);
    paths += `<path d="M${x1o},${y1o} A${r},${r} 0 ${largeArc} 1 ${x2o},${y2o} L${x1i},${y1i} A${ir},${ir} 0 ${largeArc} 0 ${x2i},${y2i} Z" fill="${slice.color}" />`;
    startAngle = endAngle;
  }

  slices.forEach((s) => {
    legendItems += `<div style="display:flex;align-items:center;gap:6px;"><div style="width:10px;height:10px;border-radius:2px;background:${s.color};flex-shrink:0;"></div><span style="font-size:11px;color:#52525b;">${esc(s.name)} (${s.value})</span></div>`;
  });

  return `<div style="display:flex;align-items:center;gap:24px;">
    <svg viewBox="0 0 200 200" width="160" height="160">${paths}
      <text x="${cx}" y="${cy - 4}" text-anchor="middle" style="font-size:22px;font-weight:700;fill:#18181b;">${total}</text>
      <text x="${cx}" y="${cy + 14}" text-anchor="middle" style="font-size:10px;fill:#71717a;">total</text>
    </svg>
    <div style="display:flex;flex-direction:column;gap:4px;">${legendItems}</div>
  </div>`;
}

function buildHBarChartSVG(bars: { name: string; value: number; color: string }[], maxVal: number): string {
  const barH = 24, gap = 8;
  const totalH = bars.length * (barH + gap);
  const labelW = 50, barAreaW = 200;
  let rects = "";
  bars.forEach((b, i) => {
    const y = i * (barH + gap);
    const w = maxVal > 0 ? (b.value / maxVal) * barAreaW : 0;
    rects += `<g>
      <text x="${labelW - 6}" y="${y + barH / 2 + 4}" text-anchor="end" style="font-size:11px;fill:#71717a;">${esc(b.name)}</text>
      <rect x="${labelW}" y="${y}" width="${w}" height="${barH}" rx="4" fill="${b.color}" />
      <text x="${labelW + w + 6}" y="${y + barH / 2 + 4}" style="font-size:11px;font-weight:600;fill:#3f3f46;">${b.value}</text>
    </g>`;
  });
  return `<svg viewBox="0 0 ${labelW + barAreaW + 40} ${totalH}" width="${labelW + barAreaW + 40}" height="${totalH}">${rects}</svg>`;
}

function buildVBarChartSVG(bars: { name: string; value: number }[], color: string): string {
  const maxVal = Math.max(...bars.map((b) => b.value), 1);
  const barW = 40, gap = 12, chartH = 140, labelH = 40;
  const totalW = bars.length * (barW + gap);
  let rects = "";
  bars.forEach((b, i) => {
    const x = i * (barW + gap);
    const h = (b.value / maxVal) * chartH;
    const y = chartH - h;
    rects += `<g>
      <rect x="${x}" y="${y}" width="${barW}" height="${h}" rx="4" fill="${color}" />
      <text x="${x + barW / 2}" y="${chartH + 16}" text-anchor="middle" style="font-size:9px;fill:#71717a;">${esc(b.name)}</text>
      <text x="${x + barW / 2}" y="${y - 4}" text-anchor="middle" style="font-size:10px;font-weight:600;fill:#3f3f46;">${b.value}</text>
    </g>`;
  });
  return `<svg viewBox="0 0 ${totalW} ${chartH + labelH}" width="${totalW}" height="${chartH + labelH}">${rects}</svg>`;
}

function buildDashboardHtml(ctx: ResearchPDFContext): string {
  const { data, users } = ctx;

  const genderMap: Record<string, number> = {};
  users.forEach((u) => { genderMap[u.sexo] = (genderMap[u.sexo] ?? 0) + 1; });
  const genderSlices = Object.entries(genderMap).map(([name, value], i) => ({
    name, value, color: CHART_COLORS[i % CHART_COLORS.length],
  }));

  const ageRanges: Record<string, number> = { "18–25": 0, "26–35": 0, "36–45": 0, "46–55": 0, "56+": 0 };
  users.forEach((u) => {
    if (u.idade <= 25) ageRanges["18–25"]++;
    else if (u.idade <= 35) ageRanges["26–35"]++;
    else if (u.idade <= 45) ageRanges["36–45"]++;
    else if (u.idade <= 55) ageRanges["46–55"]++;
    else ageRanges["56+"]++;
  });
  const ageBars = Object.entries(ageRanges)
    .filter(([, v]) => v > 0)
    .map(([name, value], i) => ({ name, value, color: CHART_COLORS[i % CHART_COLORS.length] }));
  const ageMax = Math.max(...ageBars.map((b) => b.value), 1);

  const eduMap: Record<string, number> = {};
  users.forEach((u) => { eduMap[u.escolaridade] = (eduMap[u.escolaridade] ?? 0) + 1; });
  const eduBars = Object.entries(eduMap)
    .sort((a, b) => b[1] - a[1])
    .map(([name, value]) => ({ name, value }));

  const themes = data.blocos.map((b) => b.titulo);
  const totalCitacoes = data.blocos.reduce((sum, b) => sum + b.citacoes.length, 0);

  return `
  ${buildSectionTitle("Dados da amostra", "Perfil demográfico")}
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;">
    <div class="section" style="border:1px solid ${LINE};border-radius:12px;padding:20px;">
      <h3 style="font-size:13px;font-weight:600;color:${INK};margin-bottom:14px;">Distribuição por gênero</h3>
      ${buildPieChartSVG(genderSlices, users.length)}
    </div>
    <div class="section" style="border:1px solid ${LINE};border-radius:12px;padding:20px;">
      <h3 style="font-size:13px;font-weight:600;color:${INK};margin-bottom:14px;">Faixa etária</h3>
      ${buildHBarChartSVG(ageBars, ageMax)}
    </div>
    <div class="section" style="border:1px solid ${LINE};border-radius:12px;padding:20px;">
      <h3 style="font-size:13px;font-weight:600;color:${INK};margin-bottom:14px;">Escolaridade</h3>
      ${buildVBarChartSVG(eduBars, CHART_COLORS[1])}
    </div>
    <div class="section" style="border:1px solid ${LINE};border-radius:12px;padding:20px;">
      <h3 style="font-size:13px;font-weight:600;color:${INK};margin-bottom:14px;">Temas abordados</h3>
      <div style="display:flex;flex-wrap:wrap;gap:6px;">
        ${themes.map((t) => `<span style="display:inline-block;background:${CHIP_BG};color:${INK_MID};border-radius:6px;padding:4px 10px;font-size:11px;font-weight:500;">${esc(t)}</span>`).join("")}
      </div>
      <p style="font-size:11px;color:${INK_FAINT};margin-top:10px;">${totalCitacoes} citações extraídas de ${users.length} personas</p>
    </div>
  </div>`;
}

/* ── Dados de ficha da persona (demográficos / comportamentais / firmográficos) ── */

/** Grade rótulo:valor no padrão do PDF. Omite pares sem valor; "" se nada sobrar. */
function buildFieldGrid(pairs: { label: string; value?: string | number }[], cols: 1 | 2): string {
  const cells = pairs
    .filter((p) => p.value !== undefined && p.value !== null && String(p.value).trim() !== "")
    .map((p) => `
      <div>
        <p style="font-size:10px;font-weight:600;color:${INK_FAINT};letter-spacing:0.03em;margin-bottom:2px;">${esc(p.label)}</p>
        <p style="font-size:13px;color:${INK_MID};line-height:1.4;">${esc(String(p.value))}</p>
      </div>`);
  if (cells.length === 0) return "";
  return `<div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px 20px;">${cells.join("")}</div>`;
}

/** Bloco rotulado (cabeçalho ACCENT + grade). "" quando a grade vem vazia. */
function buildPersonaBlock(title: string, gridHtml: string): string {
  if (!gridHtml) return "";
  return `
    <div>
      <p style="font-size:11px;font-weight:700;color:${ACCENT};letter-spacing:0.04em;margin-bottom:6px;">${esc(title)}</p>
      ${gridHtml}
    </div>`;
}

/**
 * Os 3 blocos de ficha da persona, separados: Dados demográficos, comportamentais
 * e firmográficos. Espelha `PersonaCoreDataAccordions` (mesmos campos/condições),
 * em HTML estático para o PDF. Retorna "" quando nenhum bloco tem conteúdo.
 */
export function buildPersonaCoreDataHtml(user: PersonaProfile): string {
  const demograficos = buildFieldGrid([
    { label: "Idade", value: user.idade ? `${user.idade} anos` : "" },
    { label: "Educação", value: user.escolaridade },
    { label: "Gênero", value: user.sexo },
    { label: "Cargo", value: user.cargo },
    { label: "Cidade", value: user.cidade },
    { label: "Classe Social", value: user.classe },
    { label: "Bairro", value: user.bairro },
    { label: "Renda Familiar", value: user.rendaFamiliar },
    { label: "Ocupação", value: user.profissao },
    { label: "Filhos", value: user.filhos === 0 ? "Não" : `Sim (${user.filhos})` },
    { label: "Idade dos Filhos", value: user.idadeFilhos },
    { label: "Estado Civil", value: user.estadoCivil },
    ...(user.atributosDemograficos ?? []).map((a) => ({ label: a.nome, value: a.valor })),
  ], 2);

  const comportamentais = user.atributosComportamentais?.length
    ? buildFieldGrid(
        user.atributosComportamentais
          .filter((a) => a.nome?.trim() && a.valor?.trim())
          .map((a) => ({ label: a.nome, value: a.valor })),
        1,
      )
    : "";

  const firmoRows = [
    { label: "Características da Empresa", value: user.b2b?.caracteristicasEmpresa },
    { label: "Responsabilidades Profissionais", value: user.b2b?.responsabilidadesProfissionais },
    { label: "Processo de Decisão", value: user.b2b?.processoDecisao },
    { label: "Exposição a Risco", value: user.b2b?.exposicaoRisco },
    { label: "Ambição e Evolução", value: user.b2b?.ambicaoEvolucao },
    ...(user.atributosFirmograficos ?? []).map((a) => ({ label: a.nome, value: a.valor })),
  ];
  const firmograficos = user.b2b || (user.atributosFirmograficos?.length ?? 0) > 0
    ? buildFieldGrid(firmoRows, 1)
    : "";

  const blocks = [
    buildPersonaBlock("Dados demográficos", demograficos),
    buildPersonaBlock("Dados comportamentais", comportamentais),
    buildPersonaBlock("Dados firmográficos", firmograficos),
  ].filter(Boolean);
  if (blocks.length === 0) return "";
  return `<div style="display:flex;flex-direction:column;gap:12px;margin-bottom:14px;">${blocks.join("")}</div>`;
}

/* ── Respostas individuais (por persona) ──────────────── */

function buildRespostasHtml(ctx: ResearchPDFContext): string {
  const { data, users } = ctx;

  const cards = users.map((user) => {
    const persona = data.personas.find((p) => p.nome.split(" ")[0] === user.nome.split(" ")[0])
      ?? data.personas[users.findIndex((u) => u.id === user.id)];
    if (!persona || persona.respostas.length === 0) return "";

    const avatar = generateAvatar({ seed: user.nome, sexo: user.sexo as "Feminino" | "Masculino", idade: user.idade });

    const blocos = [...new Set(persona.respostas.map((r) => r.bloco))];
    const blocosHtml = blocos.map((bloco) => {
      const respostas = persona.respostas.filter((r) => r.bloco === bloco);
      return `
        <div class="section" style="border:1px solid ${LINE};border-radius:10px;padding:16px 20px;margin-bottom:10px;background:#ffffff;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <p style="font-size:13px;font-weight:600;color:${INK};">${esc(bloco)}</p>
            <span style="font-size:10px;font-weight:500;color:${INK_SOFT};background:${CHIP_BG};border-radius:6px;padding:2px 8px;">${respostas.length}</span>
          </div>
          ${respostas.map((r) => `
            <div style="padding:10px 0;border-top:1px solid ${CHIP_BG};">
              <p style="font-size:11px;font-style:italic;color:${INK_FAINT};margin-bottom:4px;">${esc(r.pergunta)}</p>
              <p style="font-size:13px;color:#27272a;line-height:1.55;">${esc(r.resposta)}</p>
            </div>`).join("")}
        </div>`;
    }).join("");

    return `
      <div class="section" style="border:1px solid ${LINE};border-radius:12px;padding:20px;margin-bottom:16px;background:${SURFACE};">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px;">
          <img src="${avatar}" width="40" height="40" style="border-radius:50%;border:2px solid ${LINE};" />
          <div>
            <p style="font-size:15px;font-weight:600;color:${INK};">${esc(user.nome)}</p>
            <p style="font-size:12px;color:${INK_MUTED};">${esc(user.profissao)} · ${user.idade} anos</p>
          </div>
        </div>
        ${buildPersonaCoreDataHtml(user)}
        ${blocosHtml}
      </div>`;
  }).join("");

  const emptyState = `<p style="font-size:12px;color:${INK_FAINT};">Nenhuma resposta disponível.</p>`;

  return `
  ${buildSectionTitle("Respostas individuais", "Entrevistas completas")}
  ${cards || emptyState}`;
}

/* ── Footer ───────────────────────────────────────────── */

function buildFooterHtml(title: string) {
  return `<div style="margin-top:32px;padding-top:16px;border-top:1px solid ${LINE};font-size:10px;color:${INK_FAINT};text-align:center;">
    Relatório gerado automaticamente · ${esc(title)}
  </div>`;
}

/* ── Public exports ───────────────────────────────────── */

function docTitle(ctx: ResearchPDFContext): string {
  return ctx.reviewName?.trim() || ctx.data.nome;
}

export function exportResearchFullPDF(ctx: ResearchPDFContext) {
  const title = docTitle(ctx);
  runExport(`${title} — Relatório`, () => {
    const body = [
      buildCoverHtml(ctx, "Relatório completo da pesquisa"),
      buildObjetivoCardHtml(ctx.template, ctx.objetivo, ctx.contextFileNames),
      buildSinteseHtml(ctx),
      `<div class="page-break"></div>`,
      buildDashboardHtml(ctx),
      `<div class="page-break"></div>`,
      buildRespostasHtml(ctx),
      buildFooterHtml(title),
    ].join("\n");
    printHtml(`${title} — Relatório`, body);
  });
}

export function exportResearchSintesePDF(ctx: ResearchPDFContext) {
  const title = docTitle(ctx);
  const citacoesTotal = ctx.data.blocos.reduce((sum, b) => sum + b.citacoes.length, 0);
  runExport(`${title} — Síntese`, () => {
    const body = [
      buildCoverHtml(ctx, "Síntese da pesquisa", {
        stats: [
          { label: "Blocos", value: ctx.data.stats.blocos },
          { label: "Perguntas", value: ctx.data.stats.perguntas },
          { label: "Citações", value: citacoesTotal },
        ],
      }),
      buildObjetivoCardHtml(ctx.template, ctx.objetivo, ctx.contextFileNames),
      buildSinteseHtml(ctx),
      buildFooterHtml(title),
    ].join("\n");
    printHtml(`${title} — Síntese`, body);
  });
}

export function exportResearchDashboardPDF(ctx: ResearchPDFContext) {
  const title = docTitle(ctx);
  runExport(`${title} — Dados da amostra`, () => {
    const body = [
      buildCoverHtml(ctx, "Dados da amostra", {
        stats: [
          { label: "Personas", value: ctx.data.stats.personas },
          { label: "Blocos", value: ctx.data.stats.blocos },
        ],
      }),
      buildDashboardHtml(ctx),
      buildFooterHtml(title),
    ].join("\n");
    printHtml(`${title} — Dados da amostra`, body);
  });
}

export function exportResearchResponsesPDF(ctx: ResearchPDFContext) {
  const title = docTitle(ctx);
  runExport(`${title} — Respostas individuais`, () => {
    const body = [
      buildCoverHtml(ctx, "Respostas individuais", {
        stats: [
          { label: "Personas", value: ctx.data.stats.personas },
          { label: "Respostas", value: ctx.data.stats.respostas },
        ],
      }),
      buildRespostasHtml(ctx),
      buildFooterHtml(title),
    ].join("\n");
    printHtml(`${title} — Respostas individuais`, body);
  });
}

/* ── Persona group (single combined PDF) ──────────────── */

export function exportPersonasGroupPDF(users: PersonaProfile[], entrevista: EntrevistaResultado, groupLabel?: string) {
  const title = groupLabel?.trim() || "Grupo de personas";
  runExport(`${title} — Personas`, () => {
    exportPersonasGroupPDFBody(users, entrevista, title);
  });
}

function exportPersonasGroupPDFBody(users: PersonaProfile[], entrevista: EntrevistaResultado, title: string) {
  const userCards = users.map((user) => {
    const avatar = generateAvatar({ seed: user.nome, sexo: user.sexo as "Feminino" | "Masculino", idade: user.idade });

    const persona = entrevista.personas.find((p) => p.nome.split(" ")[0] === user.nome.split(" ")[0]);
    let respostasHtml = "";
    if (persona && persona.respostas.length > 0) {
      const blocos = [...new Set(persona.respostas.map((r) => r.bloco))];
      respostasHtml = blocos.map((bloco) => {
        const respostas = persona.respostas.filter((r) => r.bloco === bloco);
        return `
          <div style="margin-top:10px;">
            <p style="font-size:11px;font-weight:600;color:#7c3aed;letter-spacing:0.04em;margin-bottom:6px;">${esc(bloco)}</p>
            ${respostas.map((r) => `
              <div style="background:#fafafa;border-radius:8px;padding:10px 14px;margin-bottom:6px;">
                <p style="font-size:11px;color:#a1a1aa;font-style:italic;margin-bottom:4px;">${esc(r.pergunta)}</p>
                <p style="font-size:13px;color:#27272a;line-height:1.55;">${esc(r.resposta)}</p>
              </div>`).join("")}
          </div>`;
      }).join("");
    }

    return `
      <div class="section" style="border:1px solid #e4e4e7;border-radius:12px;padding:22px;margin-bottom:18px;">
        <div style="display:flex;align-items:center;gap:14px;margin-bottom:12px;">
          <img src="${avatar}" width="52" height="52" style="border-radius:50%;border:2px solid #e4e4e7;" />
          <div>
            <div style="font-size:17px;font-weight:700;color:#18181b;">${esc(user.nome)}</div>
            <div style="font-size:12px;color:#71717a;">${esc(user.profissao)} · ${user.idade} anos</div>
          </div>
        </div>
        ${buildPersonaCoreDataHtml(user)}
        <p style="font-size:13px;color:#52525b;line-height:1.6;">${esc(user.resumo)}</p>
        ${respostasHtml}
      </div>`;
  }).join("");

  const body = `
    <h1 style="font-size:22px;font-weight:700;color:#18181b;">${esc(title)}</h1>
    <p style="font-size:12px;color:#71717a;margin-top:6px;">${users.length} personas · ${new Date().toLocaleDateString("pt-BR")}</p>
    <div style="margin-top:24px;">${userCards}</div>
    ${buildFooterHtml(title)}`;

  printHtml(`${title} — Personas`, body);
}

