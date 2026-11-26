/**
 * Chunk de um build antigo. Depois de um deploy, a aba que ainda roda o `index`
 * velho pede ao abrir uma tela sob demanda um arquivo que não existe mais; o
 * servidor responde com o `index.html`, o navegador recusa HTML como módulo, e a
 * `ErrorBoundary` derrubava a tela inteira com "Algo deu errado". O Vite avisa
 * pelo `vite:preloadError`: recarregar pega o build novo.
 *
 * A guarda é por tempo, e não uma chave limpa quando o app sobe: se o chunk que
 * falta é o da própria tela de entrada, o app sobe, falha e recarrega de novo, em
 * laço. Dentro do intervalo o erro segue para o fallback, que diz o que houve.
 */
const CHAVE = "flint:recarregou-por-chunk";
const INTERVALO_MS = 10_000;

let falhou = false;

/** Um chunk falhou nesta página: o fallback troca "Algo deu errado" por "versão nova". */
export function chunkFalhou(): boolean {
  return falhou;
}

/** Só para teste. */
export function reiniciarEstadoDoChunk(): void {
  falhou = false;
}

interface Dependencias {
  agora?: number;
  storage?: Pick<Storage, "getItem" | "setItem">;
  reload?: () => void;
}

/** Recarrega uma vez por intervalo; devolve `true` quando recarregou. */
export function tratarFalhaDeChunk(
  evento: { preventDefault: () => void },
  { agora = Date.now(), storage = sessionStorage, reload = () => window.location.reload() }: Dependencias = {},
): boolean {
  falhou = true;
  let ultima = Number.NEGATIVE_INFINITY;
  try {
    const gravada = Number(storage.getItem(CHAVE));
    if (gravada > 0) ultima = gravada;
  } catch {
    // Storage bloqueado: sem como lembrar, recarrega (no pior caso, uma vez por falha).
  }
  if (agora - ultima < INTERVALO_MS) return false;
  try {
    storage.setItem(CHAVE, String(agora));
  } catch {
    // idem
  }
  evento.preventDefault();
  reload();
  return true;
}

export function registrarRecargaPorChunk(alvo: Window = window): void {
  alvo.addEventListener("vite:preloadError", (evento) => {
    tratarFalhaDeChunk(evento);
  });
}
