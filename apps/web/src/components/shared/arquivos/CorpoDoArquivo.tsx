import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { MoveHorizontal, ZoomIn, ZoomOut } from "lucide-react";
import { IconButton } from "@aira/ui/components/icon-button";
import { Skeleton } from "@aira/ui/components/skeleton";

/**
 * O corpo binário do arquivo aberto (camada C1 da spec `2026-10-23-arquivos`): o PDF em
 * páginas que o api-app desenha, com rolagem, zoom e o selo da página; a imagem inteira;
 * e o imprimir das páginas. Quem busca as páginas é quem monta (`carregarPagina`): aqui
 * só se desenha o que chega.
 */

/** Os degraus do zoom das páginas; 100 é a largura da janela. */
export const ZOOM = [50, 75, 100, 125, 150, 200];

/** Os três botões e a porcentagem, para o meio da `BarraDoArquivo`. */
export function ControleDeZoom({ zoom, onChange }: { zoom: number; onChange: (zoom: number) => void }) {
  const passo = ZOOM.indexOf(zoom);
  return (
    <>
      <IconButton label="Diminuir zoom" size="xs" disabled={passo <= 0} onClick={() => onChange(ZOOM[passo - 1]!)}>
        <ZoomOut />
      </IconButton>
      <span className="w-10 text-center text-xs text-muted-foreground tabular-nums">{zoom}%</span>
      <IconButton
        label="Aumentar zoom"
        size="xs"
        disabled={passo >= ZOOM.length - 1}
        onClick={() => onChange(ZOOM[passo + 1]!)}
      >
        <ZoomIn />
      </IconButton>
      <IconButton label="Ajustar à largura" size="xs" disabled={zoom === 100} onClick={() => onChange(100)}>
        <MoveHorizontal />
      </IconButton>
    </>
  );
}

/**
 * As páginas uma embaixo da outra, cada uma buscada quando a rolagem chega perto dela.
 * Enquanto não chega, a página guarda o lugar na proporção da primeira que carregou,
 * para a barra de rolagem não pular. O selo segue a página que ocupa o meio da janela.
 */
export function PaginasDoPdf({
  total,
  zoom,
  carregarPagina,
}: {
  total: number;
  zoom: number;
  carregarPagina: (pagina: number) => Promise<Blob>;
}) {
  const rolagem = useRef<HTMLDivElement>(null);
  const paginas = useRef<(HTMLDivElement | null)[]>([]);
  const [atual, setAtual] = useState(1);
  // Largura sobre altura; nasce A4 em pé e passa a ser a da primeira página.
  const [proporcao, setProporcao] = useState(1 / Math.SQRT2);

  const aoRolar = () => {
    const caixa = rolagem.current?.getBoundingClientRect();
    if (!caixa) return;
    const meio = caixa.top + caixa.height / 2;
    const i = paginas.current.findIndex((p) => {
      const r = p?.getBoundingClientRect();
      return r ? r.top <= meio && r.bottom >= meio : false;
    });
    if (i >= 0) setAtual(i + 1);
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={rolagem} onScroll={aoRolar} className="absolute inset-0 overflow-auto bg-muted/40 p-4">
        <div className="flex flex-col gap-4">
          {Array.from({ length: total }, (_, i) => (
            <div
              key={i}
              ref={(el) => {
                paginas.current[i] = el;
              }}
              className="mx-auto shrink-0"
              style={{ width: `${zoom}%` }}
            >
              <PaginaDoPdf
                numero={i + 1}
                proporcao={proporcao}
                raiz={rolagem}
                carregar={carregarPagina}
                onProporcao={i === 0 ? setProporcao : undefined}
              />
            </div>
          ))}
        </div>
      </div>
      <span className="pointer-events-none absolute right-4 bottom-4 rounded-md bg-foreground/80 px-2 py-1 text-xs font-medium text-background tabular-nums">
        Página {atual} / {total}
      </span>
    </div>
  );
}

function PaginaDoPdf({
  numero,
  proporcao,
  raiz,
  carregar,
  onProporcao,
}: {
  numero: number;
  proporcao: number;
  raiz: RefObject<HTMLDivElement | null>;
  carregar: (pagina: number) => Promise<Blob>;
  onProporcao?: (p: number) => void;
}) {
  const lugar = useRef<HTMLDivElement>(null);
  const [perto, setPerto] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);

  // Começa a buscar uma tela e meia antes de a página aparecer.
  useEffect(() => {
    const el = lugar.current;
    if (!el || perto) return;
    if (typeof IntersectionObserver === "undefined") {
      setPerto(true);
      return;
    }
    const observador = new IntersectionObserver(
      (entradas) => entradas.some((e) => e.isIntersecting) && setPerto(true),
      { root: raiz.current, rootMargin: "150% 0px" },
    );
    observador.observe(el);
    return () => observador.disconnect();
  }, [perto, raiz]);

  useEffect(() => {
    if (!perto) return;
    let vivo = true;
    let criada: string | null = null;
    carregar(numero).then(
      (blob) => {
        if (!vivo) return;
        criada = URL.createObjectURL(blob);
        setUrl(criada);
      },
      () => vivo && setFalhou(true),
    );
    return () => {
      vivo = false;
      if (criada) URL.revokeObjectURL(criada);
    };
  }, [perto, numero, carregar]);

  if (url) {
    return (
      <img
        src={url}
        alt={`Página ${numero}`}
        className="block w-full rounded-sm bg-background shadow-sm"
        onLoad={(e) => onProporcao?.(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
      />
    );
  }
  return (
    <div ref={lugar} style={{ aspectRatio: proporcao }} className="w-full rounded-sm bg-background shadow-sm">
      {falhou ? (
        <p className="flex h-full items-center justify-center p-4 text-center text-xs text-muted-foreground">
          Não foi possível carregar a página {numero}.
        </p>
      ) : (
        <Skeleton className="h-full w-full rounded-sm" />
      )}
    </div>
  );
}

export function ImagemDoArquivo({ nome, url }: { nome: string; url?: string }) {
  if (!url) return <Aviso>Sem prévia: o arquivo ainda não está disponível para leitura.</Aviso>;
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-muted/40 p-6">
      <img src={url} alt={nome} className="max-h-full max-w-full rounded-md object-contain" />
    </div>
  );
}

/** Uma frase no meio do corpo: lendo, sem prévia, falhou. */
export function Aviso({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center p-6 text-center text-sm text-muted-foreground">
      {children}
    </div>
  );
}

/** Imprime as páginas já desenhadas, uma por folha, num iframe fora da tela: o PDF não
    passa mais pelo visualizador do navegador, então o imprimir é nosso. */
export async function imprimirPaginas(titulo: string, total: number, carregar: (pagina: number) => Promise<Blob>) {
  const blobs = await Promise.all(Array.from({ length: total }, (_, i) => carregar(i + 1)));
  const urls = blobs.map((b) => URL.createObjectURL(b));
  const quadro = document.createElement("iframe");
  quadro.setAttribute("aria-hidden", "true");
  quadro.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  const imagens = urls.map((u) => `<img src="${u}">`).join("");
  quadro.srcdoc = `<!doctype html><title>${titulo.replace(/</g, "&lt;")}</title><style>@page{margin:0}body{margin:0}img{display:block;width:100%;page-break-after:always}</style>${imagens}`;
  const limpar = () => {
    quadro.remove();
    urls.forEach((u) => URL.revokeObjectURL(u));
  };
  quadro.onload = () => {
    const janela = quadro.contentWindow;
    if (!janela) return limpar();
    janela.addEventListener("afterprint", limpar, { once: true });
    janela.focus();
    janela.print();
  };
  document.body.appendChild(quadro);
}
