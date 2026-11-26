import type { PersonaProfile, EntrevistaResultado } from "@/features/users/types";
import type { PersonaGroup } from "@/features/synthetic-users/types";
import { generateAvatar } from "@/lib/avatar";
import { toast } from "sonner";

/* ── Helpers ─────────────────────────────────────────── */

function esc(s: string) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

/* ── PDF (HTML print) ────────────────────────────────── */

function badgeHtml(text: string) {
  return `<span style="display:inline-block;background:#f4f4f5;color:#3f3f46;border-radius:6px;padding:3px 10px;font-size:11px;font-weight:500;margin:2px 2px;">${esc(text)}</span>`;
}

function fieldRow(label: string, value: string | number | null | undefined) {
  if (value === null || value === undefined || value === "") return "";
  return `<tr><td style="font-size:10px;font-weight:500;color:#a1a1aa;padding:4px 12px 4px 0;vertical-align:top;white-space:nowrap;">${esc(label)}</td><td style="font-size:13px;color:#27272a;padding:4px 0;">${esc(String(value))}</td></tr>`;
}

function tagGroupHtml(label: string, items: string[] | undefined) {
  if (!items?.length) return "";
  return `<div style="margin-top:8px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">${esc(label)}</p><div>${items.map(badgeHtml).join("")}</div></div>`;
}

function sectionHtml(title: string, content: string) {
  return `
    <div style="margin-top:24px;page-break-inside:avoid;">
      <div style="font-size:13px;font-weight:600;color:#18181b;padding-bottom:8px;border-bottom:1px solid #e4e4e7;margin-bottom:12px;">${esc(title)}</div>
      ${content}
    </div>`;
}

/** Envolve `inner` em `sectionHtml` só quando há conteúdo — evita a seção
 *  fantasma (título com corpo vazio) quando todos os campos estão ausentes. */
function optionalSectionHtml(title: string, inner: string) {
  return inner ? sectionHtml(title, inner) : "";
}

/** Seção "Dados comportamentais" (rótulo:valor) a partir de `atributosComportamentais`.
 *  Mesmo layout nativo (sectionHtml + fieldRow). "" quando não há atributos. */
function comportamentaisSectionHtml(user: PersonaProfile) {
  const items = (user.atributosComportamentais ?? []).filter((a) => a.nome?.trim() && a.valor?.trim());
  if (!items.length) return "";
  const rows = items.map((a) => fieldRow(a.nome, a.valor)).join("");
  return sectionHtml("Comportamental", `<table style="border-collapse:collapse;width:100%;">${rows}</table>`);
}

/** Linhas rótulo:valor de atributos customizados (demográficos/firmográficos),
 *  filtrando itens sem nome ou valor. "" quando não há itens válidos. */
function customFieldRows(items?: { nome: string; valor: string }[]) {
  return (items ?? [])
    .filter((a) => a.nome?.trim() && a.valor?.trim())
    .map((a) => fieldRow(a.nome, a.valor))
    .join("");
}

/** Seção "Demografia" no layout nativo, com os campos fixos + os atributos
 *  demográficos CUSTOM do briefing (`atributosDemograficos`) ao final. */
export function demografiaSectionHtml(user: PersonaProfile) {
  return sectionHtml("Demografia", `
    <table style="border-collapse:collapse;width:100%;">
      ${fieldRow("Idade", `${user.idade} anos`)}
      ${fieldRow("Gênero", user.sexo)}
      ${fieldRow("Cidade", user.cidade)}
      ${fieldRow("Bairro", user.bairro)}
      ${fieldRow("Ocupação", user.profissao)}
      ${fieldRow("Cargo", user.cargo)}
      ${fieldRow("Educação", user.escolaridade)}
      ${fieldRow("Renda Familiar", user.rendaFamiliar)}
      ${fieldRow("Classe Social", user.classe)}
      ${fieldRow("Estado Civil", user.estadoCivil)}
      ${fieldRow("Filhos", user.filhos === 0 ? "Não" : `Sim (${user.filhos})`)}
      ${fieldRow("Idade dos Filhos", user.idadeFilhos)}
      ${customFieldRows(user.atributosDemograficos)}
    </table>`);
}

/** Seção "Dados firmográficos" (B2B) no layout nativo — campos B2B fixos + os
 *  atributos firmográficos CUSTOM do briefing. Renderiza quando há qualquer um
 *  dos dois; "" quando ambos ausentes/vazios. */
export function firmograficosSectionHtml(user: PersonaProfile) {
  const b = user.b2b;
  const hasFixed = !!(b && (b.caracteristicasEmpresa || b.responsabilidadesProfissionais || b.processoDecisao || b.exposicaoRisco || b.ambicaoEvolucao));
  const customRowsHtml = customFieldRows(user.atributosFirmograficos);
  if (!hasFixed && !customRowsHtml) return "";
  const inner = `<table style="border-collapse:collapse;width:100%;">
      ${b ? `${fieldRow("Características da Empresa", b.caracteristicasEmpresa)}
      ${fieldRow("Responsabilidades Profissionais", b.responsabilidadesProfissionais)}
      ${fieldRow("Processo de Decisão", b.processoDecisao)}
      ${fieldRow("Exposição a Risco", b.exposicaoRisco)}
      ${fieldRow("Ambição e Evolução", b.ambicaoEvolucao)}` : ""}
      ${customRowsHtml}
    </table>`;
  return sectionHtml("Firmográfico", inner);
}

/* ── Seções compartilhadas ───────────────────────────────
 * A ficha individual (exportPDFInternal) e o bloco por persona do PDF de
 * grupo (personaBlockHtml) renderiam os MESMOS blocos, duplicados linha a
 * linha. Extraídos aqui: cada helper devolve a seção pronta ou "". */

/** Sub-bloco rotulado da Narrativa (label fixo, portanto não escapado). */
function narrativaSubBlockHtml(label: string, texto: string) {
  return `<div style="margin-top:10px;"><p style="font-size:10px;font-weight:500;color:#a1a1aa;margin-bottom:4px;">${label}</p><p style="font-size:13px;color:#27272a;line-height:1.55;">${esc(texto)}</p></div>`;
}

function narrativaSectionHtml(user: PersonaProfile) {
  const n = user.narrativa;
  const inner = [
    n?.resumo ? `<p style="font-size:13px;color:#27272a;line-height:1.65;">${esc(n.resumo)}</p>` : "",
    n?.expressaoComunicacao ? narrativaSubBlockHtml("Expressão e Comunicação", n.expressaoComunicacao) : "",
    n?.detalhesHumanizadores ? narrativaSubBlockHtml("Detalhes Humanizadores", n.detalhesHumanizadores) : "",
  ].join("");
  return optionalSectionHtml("Narrativa", inner);
}

/** Barra horizontal de um traço OCEAN. `val` ausente/NaN cai em 0. */
function oceanBarHtml(label: string, val: number) {
  const pct = Math.round((val || 0) * 100);
  return `<div style="display:flex;align-items:center;gap:10px;margin:5px 0;">
        <span style="font-size:11px;color:#71717a;width:130px;flex-shrink:0;">${label}</span>
        <div style="flex:1;height:6px;background:#f4f4f5;border-radius:3px;overflow:hidden;">
          <div style="width:${pct}%;height:100%;background:#7c3aed;border-radius:3px;"></div>
        </div>
        <span style="font-size:11px;font-weight:600;color:#3f3f46;width:34px;text-align:right;">${pct}%</span>
      </div>`;
}

function personalidadeSectionHtml(user: PersonaProfile) {
  const p = user.personalidade;
  const o = p?.ocean;
  if (!o) return "";

  const traits = [
    ["Abertura", o.openness],
    ["Conscienciosidade", o.conscientiousness],
    ["Extroversão", o.extraversion],
    ["Amabilidade", o.agreeableness],
    ["Neuroticismo", o.neuroticism],
  ] as const;

  const barsHtml = traits.map(([label, val]) => oceanBarHtml(label, val)).join("");

  const fieldsHtml = `<table style="border-collapse:collapse;width:100%;margin-top:10px;">
      ${fieldRow("Tom Base", p.tomBase)}
      ${fieldRow("Estilo de Decisão", p.estiloDecisao)}
      ${fieldRow("Tolerância a Risco", p.toleranciaRisco)}
      ${fieldRow("Racionalidade", p.racionalidade)}
    </table>`;

  return sectionHtml("Personalidade (OCEAN)", barsHtml + fieldsHtml
    + tagGroupHtml("Comunicação", p.comunicacao)
    + tagGroupHtml("Valores de Schwartz", p.valoresSchwartz));
}

function axiomasSectionHtml(user: PersonaProfile) {
  const a = user.axiomas;
  if (!a?.visaoMundo && !a?.valoresCentrais?.length) return "";

  let inner = a?.visaoMundo
    ? `<div style="background:#f5f3ff;border-radius:8px;padding:14px;margin-bottom:12px;">
        <p style="font-size:10px;font-weight:600;color:#7c3aed;margin-bottom:4px;">Visão de Mundo</p>
        <p style="font-size:13px;color:#27272a;font-style:italic;line-height:1.55;">"${esc(a.visaoMundo)}"</p>
      </div>`
    : "";
  inner += tagGroupHtml("Valores Centrais", a?.valoresCentrais);
  inner += tagGroupHtml("Anti-valores", a?.antiValores);
  inner += tagGroupHtml("Princípios Éticos", a?.principiosEticos);
  inner += tagGroupHtml("Prioridades de Vida", a?.prioridadesVida);
  return sectionHtml("Axiomas e Valores", inner);
}

function conhecimentoSectionHtml(user: PersonaProfile) {
  const c = user.conhecimento;
  // Basta o objeto existir: a seção sai mesmo com todos os campos vazios.
  if (!c) return "";

  let inner = "";
  inner += tagGroupHtml("Pontos de Conhecimento", c.pontos);
  inner += tagGroupHtml("Tópicos Especialista", c.expertTopics);
  inner += tagGroupHtml("Conhecimento Intermediário", c.intermediateTopics);
  inner += tagGroupHtml("Desconhece", c.ignorantTopics);
  inner += `<table style="border-collapse:collapse;width:100%;margin-top:10px;">
      ${fieldRow("Velocidade de Aprendizado", c.velocidadeAprendizado)}
      ${fieldRow("Consciência de Marca", c.conscienciaMarca)}
    </table>`;
  return sectionHtml("Conhecimento de Domínio", inner);
}

function consumoSectionHtml(user: PersonaProfile) {
  const resumo = user.consumo?.resumo;
  if (!resumo) return "";
  return sectionHtml("Consumo", `<p style="font-size:13px;color:#27272a;line-height:1.65;">${esc(resumo)}</p>`);
}

/** Seção "Comportamento". Gateia pelo CONTEÚDO, não pelo `resumo`: o gate
 *  antigo (`if (!c?.resumo) return ""`) abortava a seção inteira e levava
 *  embora ganhos, dores e necessidades preenchidos quando o resumo vinha
 *  vazio — enquanto o modal gateia pelas próprias listas
 *  (`PersonaProfileSections`, `hasBoxes`). */
function comportamentoSectionHtml(user: PersonaProfile) {
  const c = user.comportamento;
  const inner = [
    c?.resumo ? `<p style="font-size:13px;color:#27272a;line-height:1.65;">${esc(c.resumo)}</p>` : "",
    tagGroupHtml("Ganhos", c?.ganhos),
    tagGroupHtml("Dores", c?.dores),
    tagGroupHtml("Necessidades", c?.necessidades),
  ].join("");
  return optionalSectionHtml("Comportamento", inner);
}

/** Parágrafo rotulado da Psicologia (rótulo fixo, portanto não escapado). */
function psicologiaParagraphHtml(label: string, texto: string, ultimo: boolean) {
  const margin = ultimo ? "" : "margin-bottom:8px;";
  return `<p style="font-size:13px;color:#27272a;line-height:1.65;${margin}"><strong>${label}:</strong> ${esc(texto)}</p>`;
}

function psicologiaSectionHtml(user: PersonaProfile) {
  const p = user.psicologia;
  const inner = [
    p?.tensaoCentral ? psicologiaParagraphHtml("Tensão Central", p.tensaoCentral, false) : "",
    p?.vulnerabilidadesMedos ? psicologiaParagraphHtml("Vulnerabilidades e Medos", p.vulnerabilidadesMedos, false) : "",
    p?.objetivosMotivacoes ? psicologiaParagraphHtml("Objetivos e Motivações", p.objetivosMotivacoes, true) : "",
  ].join("");
  return optionalSectionHtml("Psicologia", inner);
}

/** Bloco de um tema da entrevista: rótulo do bloco + cards pergunta/resposta. */
function blocoRespostasHtml(bloco: string, respostas: { pergunta: string; resposta: string }[]) {
  const cards = respostas
    .map(
      (r) => `<div style="background:#fafafa;border-radius:8px;padding:12px 16px;margin-bottom:8px;">
            <p style="font-size:11px;color:#a1a1aa;font-style:italic;margin-bottom:4px;">${esc(r.pergunta)}</p>
            <p style="font-size:13px;color:#27272a;line-height:1.55;">${esc(r.resposta)}</p>
          </div>`,
    )
    .join("");
  return `<div style="margin-top:14px;"><p style="font-size:11px;font-weight:600;color:#7c3aed;text-transform:uppercase;letter-spacing:0.04em;margin-bottom:8px;">${esc(bloco)}</p>${cards}</div>`;
}

/** Seção "Respostas da Entrevista". A persona é casada pelo PRIMEIRO nome —
 *  a entrevista traz o nome completo, a ficha nem sempre. "" quando não há
 *  entrevista, quando ninguém casa ou quando a persona não respondeu nada. */
function entrevistaSectionHtml(user: PersonaProfile, entrevista?: EntrevistaResultado) {
  const persona = entrevista?.personas.find((p) => p.nome.split(" ")[0] === user.nome.split(" ")[0]);
  if (!persona?.respostas.length) return "";

  const blocos = [...new Set(persona.respostas.map((r) => r.bloco))];
  const blocosHtml = blocos
    .map((bloco) => blocoRespostasHtml(bloco, persona.respostas.filter((r) => r.bloco === bloco)))
    .join("");
  return sectionHtml("Respostas da Entrevista", blocosHtml);
}

/* ── Export da ficha individual ──────────────────────── */

export function exportPDF(user: PersonaProfile, entrevista?: EntrevistaResultado) {
  try {
    exportPDFInternal(user, entrevista);
    toast.success("Download iniciado", { description: `${user.nome} — Perfil` });
  } catch (err) {
    const isPopupBlocked = err instanceof Error && err.message === "POPUP_BLOCKED";
    toast.error("Nao foi possivel exportar", {
      description: isPopupBlocked
        ? "O navegador bloqueou a janela de impressao. Habilite pop-ups para este site."
        : "Ocorreu um erro ao gerar o arquivo. Tente novamente.",
    });
  }
}

function exportPDFInternal(user: PersonaProfile, entrevista?: EntrevistaResultado) {
  const avatar = generateAvatar({ seed: user.nome, sexo: user.sexo as "Feminino" | "Masculino", idade: user.idade });

  const entrevistaHtml = entrevistaSectionHtml(user, entrevista);
  const comportamentaisHtml = comportamentaisSectionHtml(user);
  const demografiaHtml = demografiaSectionHtml(user);
  const firmograficosHtml = firmograficosSectionHtml(user);
  const narrativaHtml = narrativaSectionHtml(user);
  const personalidadeHtml = personalidadeSectionHtml(user);
  const axiomasHtml = axiomasSectionHtml(user);
  const conhecimentoHtml = conhecimentoSectionHtml(user);
  const consumoHtml = consumoSectionHtml(user);
  // Mesmas seções, mesma ordem de `personaBlockHtml`: o PDF individual renderia
  // OITO seções contra as DEZ do PDF de grupo porque estas duas não eram
  // interpoladas aqui, apesar de os helpers já existirem.
  const comportamentoHtml = comportamentoSectionHtml(user);
  const psicologiaHtml = psicologiaSectionHtml(user);

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${esc(user.nome)} — Perfil</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif; color: #18181b; padding: 48px 56px; max-width: 800px; margin: 0 auto; line-height: 1.5; }
    @media print {
      body { padding: 20px; }
      @page { margin: 18mm 14mm; size: A4; }
    }
  </style>
</head>
<body>
  <div style="text-align:center;font-size:11px;color:#a1a1aa;margin-bottom:12px;">${new Date().toLocaleDateString("pt-BR")} · ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</div>

  <div style="display:flex;align-items:center;gap:16px;margin-bottom:16px;">
    <img src="${avatar}" width="56" height="56" style="border-radius:50%;border:2px solid #e4e4e7;" />
    <div>
      <div style="font-size:20px;font-weight:700;color:#18181b;">${esc(user.nome)}</div>
      <div style="font-size:13px;color:#71717a;">${esc(user.profissao)} · ${user.idade} anos</div>
      ${user.fraseAxioma ? `<div style="font-size:12px;color:#a1a1aa;font-style:italic;margin-top:3px;">"${esc(user.fraseAxioma)}"</div>` : ""}
    </div>
  </div>

  <p style="font-size:13px;color:#52525b;line-height:1.65;margin-bottom:8px;">${esc(user.resumo)}</p>

  ${entrevistaHtml}
  ${comportamentaisHtml}
  ${demografiaHtml}
  ${firmograficosHtml}
  ${narrativaHtml}
  ${personalidadeHtml}
  ${axiomasHtml}
  ${conhecimentoHtml}
  ${consumoHtml}
  ${comportamentoHtml}
  ${psicologiaHtml}

  <div style="margin-top:32px;padding-top:14px;border-top:1px solid #e4e4e7;font-size:10px;color:#a1a1aa;text-align:center;">
    Gerado por Flint
  </div>
</body>
</html>`;

  openPrintWindow(html);
}

function openPrintWindow(html: string) {
  const win = window.open("", "_blank");
  if (!win) {
    throw new Error("POPUP_BLOCKED");
  }
  win.document.write(html);
  win.document.close();
  setTimeout(() => win.print(), 500);
}

/* ── Group PDF (multi-persona) ───────────────────────── */

export function exportGroupPDF(group: PersonaGroup, personas: PersonaProfile[]) {
  if (!personas.length) {
    toast.warning("Grupo vazio", { description: "Nenhuma persona encontrada neste grupo." });
    return;
  }
  try {
    exportGroupPDFInternal(group, personas);
    toast.success("Download iniciado", { description: `${group.label} — ${personas.length} personas` });
  } catch (err) {
    const isPopupBlocked = err instanceof Error && err.message === "POPUP_BLOCKED";
    toast.error("Nao foi possivel exportar", {
      description: isPopupBlocked
        ? "O navegador bloqueou a janela de impressao. Habilite pop-ups para este site."
        : "Ocorreu um erro ao gerar o arquivo. Tente novamente.",
    });
  }
}

function personaBlockHtml(user: PersonaProfile, isFirst: boolean) {
  const avatar = generateAvatar({ seed: user.nome, sexo: user.sexo as "Feminino" | "Masculino", idade: user.idade });

  const comportamentaisHtml = comportamentaisSectionHtml(user);
  const demografiaHtml = demografiaSectionHtml(user);
  const firmograficosHtml = firmograficosSectionHtml(user);
  const narrativaHtml = narrativaSectionHtml(user);
  const personalidadeHtml = personalidadeSectionHtml(user);
  const axiomasHtml = axiomasSectionHtml(user);
  const conhecimentoHtml = conhecimentoSectionHtml(user);
  const consumoHtml = consumoSectionHtml(user);
  const comportamentoHtml = comportamentoSectionHtml(user);
  const psicologiaHtml = psicologiaSectionHtml(user);

  const pageBreak = isFirst ? "" : `<div style="page-break-before:always;"></div>`;

  return `${pageBreak}
    <div style="display:flex;align-items:center;gap:16px;margin-bottom:16px;${isFirst ? "" : "margin-top:24px;"}">
      <img src="${avatar}" width="56" height="56" style="border-radius:50%;border:2px solid #e4e4e7;" />
      <div>
        <div style="font-size:20px;font-weight:700;color:#18181b;">${esc(user.nome)}</div>
        <div style="font-size:13px;color:#71717a;">${esc(user.profissao)} · ${user.idade} anos</div>
      </div>
    </div>
    <p style="font-size:13px;color:#52525b;line-height:1.65;margin-bottom:8px;">${esc(user.resumo)}</p>
    ${comportamentaisHtml}
    ${demografiaHtml}
    ${firmograficosHtml}
    ${narrativaHtml}
    ${personalidadeHtml}
    ${axiomasHtml}
    ${conhecimentoHtml}
    ${consumoHtml}
    ${comportamentoHtml}
    ${psicologiaHtml}`;
}

function exportGroupPDFInternal(group: PersonaGroup, personas: PersonaProfile[]) {
  const personasHtml = personas.map((p, i) => personaBlockHtml(p, i === 0)).join("");

  const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>${esc(group.label)} — Grupo</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif; color: #18181b; padding: 48px 56px; max-width: 800px; margin: 0 auto; line-height: 1.5; }
    @media print {
      body { padding: 20px; }
      @page { margin: 18mm 14mm; size: A4; }
    }
  </style>
</head>
<body>
  <div style="text-align:center;margin-bottom:24px;">
    <div style="font-size:11px;color:#a1a1aa;margin-bottom:8px;">${new Date().toLocaleDateString("pt-BR")} · ${new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</div>
    <div style="font-size:22px;font-weight:700;color:#18181b;">${esc(group.label)}</div>
    <div style="font-size:13px;color:#71717a;margin-top:4px;">${personas.length} ${personas.length === 1 ? "persona" : "personas"}</div>
  </div>

  ${personasHtml}

  <div style="margin-top:32px;padding-top:14px;border-top:1px solid #e4e4e7;font-size:10px;color:#a1a1aa;text-align:center;">
    Gerado por Flint
  </div>
</body>
</html>`;

  openPrintWindow(html);
}
