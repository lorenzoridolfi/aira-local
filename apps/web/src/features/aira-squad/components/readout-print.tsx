/**
 * Impressão do entregável estruturado em PDF (colorido, A4 multipágina).
 *
 * Estratégia: renderizar o PRÓPRIO readout (mesmos componentes, tokens e
 * paleta) num root imperativo fora da tela, no MESMO documento — assim ele
 * herda todo o CSS do app — e disparar o print do navegador ("Salvar como
 * PDF"). O modo print (ReadoutPrintContext) troca as abas por capítulos com
 * quebra de página, abre os cards expansíveis e remove viewport/sticky; o
 * bloco @media print do index.css esconde o app e pagina o A4 com
 * print-color-adjust: exact (cores preservadas).
 *
 * Por que não window.open + document.write (o caminho antigo do HTML cru):
 * a janela nova não herda o CSS compilado do Vite — o readout estilizado
 * perderia cor, fonte e layout.
 */

import type { ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { trimHyphens } from "@/lib/slugify";
import type { DeliverableData } from "../lib/squad-engine";
import { readoutTitle } from "../lib/readout";
import { deliverableToMarkdown } from "../lib/readout-markdown";
import { DeliverableReadout } from "./DeliverableReadout";
import { ReadoutPrintContext } from "./readout-print-context";

/** Readout em modo print — capítulos A4 no lugar de abas. Também usado inline
    pelo preview dev (?print=1) para inspecionar o layout de impressão. */
export function PrintableDeliverable({ data }: { data: DeliverableData }) {
  return (
    <ReadoutPrintContext.Provider value={true}>
      <DeliverableReadout data={data} />
    </ReadoutPrintContext.Provider>
  );
}

/** Wrapper genérico do contexto (para compor com outros conteúdos no futuro). */
export function ReadoutPrintProvider({ children }: { children: ReactNode }) {
  return <ReadoutPrintContext.Provider value={true}>{children}</ReadoutPrintContext.Provider>;
}

/* Largura do miolo A4 retrato em CSS px (210mm − 2×12mm de margem ≈ 703px).
   O root off-screen usa essa largura para os gráficos (ResponsiveContainer)
   medirem o tamanho REAL da página antes do print. */
const A4_CONTENT_PX = 703;

/* Teto da espera de layout: numa máquina lenta é melhor imprimir um gráfico
   quase pronto do que nunca abrir o diálogo. */
const LAYOUT_WAIT_CAP_MS = 3000;

/** Nome de arquivo do PDF exportado, na convenção do produto: "Nome da squad —
    dd-mm-aaaa HHhMM" (sem ":" nem "/", inválidos em nome de arquivo). Usa o
    timestamp da sessão ("YYYY-MM-DD HH:MM UTC" → hora local); sem timestamp,
    a hora atual. O navegador usa document.title como nome sugerido. */
export function pdfFileName(squad: string, timestamp?: string): string {
  // `squad` é o nome de exibição: o CanvasView já trocou o nome gravado pelo do
  // catálogo (`withSquadDisplayName`) antes de o entregável chegar à impressão.
  const parsed = timestamp
    ? new Date(timestamp.replace(" UTC", "Z").replace(" ", "T"))
    : new Date();
  const d = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
  const time = `${pad(d.getHours())}h${pad(d.getMinutes())}`;
  return `${squad} — ${date} ${time}`;
}

function pdfFileTitle(data: DeliverableData): string | null {
  const meta = data?.meta;
  if (!meta?.squad) return null;
  return pdfFileName(meta.squad, meta.timestamp);
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) =>
    typeof requestAnimationFrame === "function"
      ? requestAnimationFrame(() => resolve())
      : setTimeout(resolve, 16),
  );
}

/** Espera o layout do host ESTABILIZAR antes do print, em vez de um timeout
    fixo: (1) o readout montou (inclui chunk lazy da receita); (2) todo gráfico
    recharts já mediu e desenhou seu <svg> (medição via ResizeObserver leva
    frames); (3) a altura total ficou estável por 2 frames seguidos. */
async function waitForPrintLayout(host: HTMLElement): Promise<void> {
  const start = Date.now();
  const withinCap = () => Date.now() - start < LAYOUT_WAIT_CAP_MS;

  while (withinCap() && !host.querySelector(".deliverable-readout")) await nextFrame();

  const chartsPending = () =>
    Array.from(host.querySelectorAll(".recharts-responsive-container")).some(
      (c) => !c.querySelector("svg"),
    );
  while (withinCap() && chartsPending()) await nextFrame();

  let last = -1;
  let stable = 0;
  while (withinCap() && stable < 2) {
    const h = host.scrollHeight;
    stable = h === last ? stable + 1 : 0;
    last = h;
    await nextFrame();
  }
}

/** O formato markdown (glossário 09/09): o `.md` adaptado do JSON estruturado,
    com linguagem por seção e sem campo vazio. O nome do arquivo sai do título
    do entregável. Devolve false quando não há o que baixar. */
export function baixarMarkdown(data: DeliverableData): boolean {
  const md = deliverableToMarkdown(data);
  if (!md.trim()) return false;
  const slug =
    trimHyphens(
      readoutTitle(data)
        .toLowerCase()
        .normalize("NFD")
        .replaceAll(/[̀-ͯ]/g, "")
        .replaceAll(/[^a-z0-9]+/g, "-"),
    ).slice(0, 60) || "entregavel";
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug}.md`;
  a.click();
  URL.revokeObjectURL(url);
  return true;
}

/** Renderiza o entregável estruturado fora da tela e abre o diálogo de
    impressão do navegador (o usuário escolhe "Salvar como PDF"). Resolve
    quando o diálogo fecha; o root é desmontado na saída. */
export function printDeliverable(data: DeliverableData): Promise<void> {
  return new Promise((resolve) => {
    const host = document.createElement("div");
    host.className = "readout-print-host";
    host.style.width = `${A4_CONTENT_PX}px`;
    document.body.appendChild(host);
    document.body.classList.add("readout-printing");

    // O título da página vira o nome sugerido do PDF; restaurado na limpeza.
    const prevTitle = document.title;
    const fileTitle = pdfFileTitle(data);
    if (fileTitle) document.title = fileTitle;

    const root = createRoot(host);
    root.render(<PrintableDeliverable data={data} />);

    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => {
      if (fallbackTimer !== undefined) clearTimeout(fallbackTimer);
      window.removeEventListener("afterprint", cleanup);
      document.body.classList.remove("readout-printing");
      if (fileTitle) document.title = prevTitle;
      // Desmonta fora do frame do afterprint (React não pode desmontar durante render).
      setTimeout(() => {
        root.unmount();
        host.remove();
      }, 0);
      resolve();
    };
    // afterprint dispara tanto no imprimir quanto no CANCELAR do diálogo nos
    // navegadores atuais — é o sinal primário de limpeza.
    window.addEventListener("afterprint", cleanup);

    void waitForPrintLayout(host).then(() => {
      window.print();
      /* Rede de segurança apenas para navegador que NÃO dispare afterprint.
         Precisa ser longa: o diálogo fica aberto enquanto o usuário decide, e
         um fallback curto removeria o host com o diálogo na tela (imprimindo
         em branco). */
      fallbackTimer = setTimeout(() => {
        if (document.body.classList.contains("readout-printing")) cleanup();
      }, 60_000);
    });
  });
}
