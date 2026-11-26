// NÃO trocar por `import "@testing-library/jest-dom/vitest"`. Aquele entrypoint
// faz `require("vitest")` de DENTRO do node_modules do próprio jest-dom — que
// não declara vitest como dependência. O Node então resolve pelo diretório de
// hoisting do pnpm (`node_modules/.pnpm/node_modules/vitest`), que aponta para
// UMA das várias instâncias de vitest do monorepo (elas se multiplicam por peer:
// vite@6 do web, vite@7 das APIs, coverage-v8). Quando a instância hasteada não
// é a de apps/web, carrega-se uma SEGUNDA cópia do runtime do vitest — com um
// `SnapshotClient` singleton próprio, de mapa vazio. O runner registra o estado
// do snapshot na cópia A e `toMatchInlineSnapshot` o procura na cópia B:
// "The snapshot state for '<arquivo>' is not found. Did you call
// 'SnapshotClient.setup()'?" em TODO snapshot inline. Qual instância é hasteada
// depende da ordem de instalação, então passa na máquina e quebra no CodeBuild.
// `/matchers` é o entrypoint agnóstico de framework: não importa vitest, e o
// `expect` abaixo é resolvido pelo Vite a partir de apps/web — sempre a cópia A.
import * as jestDomMatchers from "@testing-library/jest-dom/matchers";
import { cleanup } from "@testing-library/react";
import { afterEach, expect, vi } from "vitest";

expect.extend(jestDomMatchers);

// jsdom gap: Radix (ScrollArea, etc.) calls ResizeObserver at mount time.
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class {
    // Os três são no-op DE PROPÓSITO: stub para o jsdom, que não implementa
    // ResizeObserver. Só precisam existir e não lançar — nenhum teste depende
    // de callback de redimensionamento.
    // Arrow como propriedade (e não método) porque `typescript:S1186` isenta
    // arrow functions, mas NÃO isenta método vazio com comentário — a própria
    // regra traz `function emptyOnPurpose() { /* comentário */ }` como exemplo
    // Noncompliant. Os nomes são fixados pela API do ResizeObserver.
    observe = () => {};
    unobserve = () => {};
    disconnect = () => {};
  } as unknown as typeof ResizeObserver;
}

// Node 25+ ships an experimental `localStorage`/`sessionStorage` (gated by
// `--localstorage-file`) that hijacks the jsdom Storage — but exposes a stub
// sem `.getItem`/`.setItem` quando o path não é fornecido. Detecta o stub e
// substitui por um in-memory Storage compatível com a interface do DOM.
function installStorageShim(name: "localStorage" | "sessionStorage") {
  const existing = (globalThis as unknown as Record<string, Storage | undefined>)[name];
  if (existing && typeof existing.getItem === "function") return;
  const store = new Map<string, string>();
  const shim: Storage = {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (key) => (store.has(key) ? store.get(key)! : null),
    key: (i) => Array.from(store.keys())[i] ?? null,
    removeItem: (key) => {
      store.delete(key);
    },
    setItem: (key, value) => {
      store.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, name, { value: shim, configurable: true, writable: true });
  if (typeof window !== "undefined") {
    Object.defineProperty(window, name, { value: shim, configurable: true, writable: true });
  }
}
installStorageShim("localStorage");
installStorageShim("sessionStorage");

// jsdom gap: a Pointer Events API não é implementada, então
// `Element.hasPointerCapture` não existe. O Radix usa a captura de ponteiro
// para decidir se um `pointerdown` no trigger vira abertura de menu — o
// `@radix-ui/react-select` chama `target.hasPointerCapture(e.pointerId)` no
// primeiro evento (dist/index.mjs:194). Sem isto, TODO teste que tente ABRIR um
// Select do Radix falha com "target.hasPointerCapture is not a function", e
// pior: a exceção sobe como *unhandled error*, contaminando o exit code de
// arquivos que nem sabiam do problema. É por isso que nenhum teste do projeto
// dirigia um Select por clique até aqui — os `onValueChange` ficavam
// inalcançáveis por construção.
if (typeof Element !== "undefined" && typeof Element.prototype.hasPointerCapture !== "function") {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}

// jsdom gap: IntersectionObserver não existe. É o motor do infinite scroll em
// OperationsPanel (as duas seções de auditoria), então sem o stub o efeito
// lança e derruba o teste no mount. Mesma classe de lacuna do ResizeObserver
// acima, e mesma solução — inclusive o motivo do arrow-como-propriedade.
// Um teste que precise DISPARAR a interseção deve declarar a própria classe
// local: este stub nunca chama o callback, de propósito.
if (typeof globalThis.IntersectionObserver === "undefined") {
  globalThis.IntersectionObserver = class {
    observe = () => {};
    unobserve = () => {};
    disconnect = () => {};
    takeRecords = () => [];
    root = null;
    rootMargin = "";
    thresholds = [];
  } as unknown as typeof IntersectionObserver;
}

// jsdom gap: o jsdom não faz layout, então `Range.getClientRects` e
// `Range.getBoundingClientRect` simplesmente NÃO EXISTEM, e `Element.scrollIntoView`
// tampouco. O ProseMirror chama os três em `EditorView.scrollToSelection` →
// `coordsAtPos` a cada transação que move a seleção (prosemirror-view/index.js:5553).
//
// POR QUE ISTO IMPORTA MUITO ALÉM DO EDITOR: a exceção não acontecia DENTRO de um
// teste — ela subia do dispatch do ProseMirror como *unhandled error*. O vitest a
// reporta como `Errors 2` e **sai com código 1 mesmo com os 2.510 testes passando**.
// Como o `apps/web/buildspec.yml` roda a suíte com
// `|| echo "[buildspec] AVISO: coverage/lcov.info NAO foi gerado..."`, o aviso
// disparava em TODA build: virou ruído permanente, e uma falha de verdade ficaria
// indistinguível dele. A cobertura em si nunca foi afetada (`reportOnFailure: true`
// grava o lcov de qualquer forma) — o dano era no sinal, não no dado.
//
// Os retornos são vazios/zerados DE PROPÓSITO: nenhum teste afere posição na tela.
// O contrato é existir e não lançar. Se algum dia um teste depender de coordenada
// real, o caminho não é enriquecer estes stubs — é não usar jsdom para aquilo.
if (typeof Range !== "undefined" && typeof Range.prototype.getClientRects !== "function") {
  const emptyRect = () =>
    ({
      x: 0, y: 0, top: 0, left: 0, bottom: 0, right: 0, width: 0, height: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  Range.prototype.getClientRects = () =>
    Object.assign([], { item: () => null, length: 0 }) as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = emptyRect;
}
if (typeof Element !== "undefined" && typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = () => {};
}
// Mesma lacuna, mesmo dano: `Element.scrollTo` também não existe no jsdom, e
// quem o chama é `scrollToPlanBlock` — o sumário do plano rola o viewport do
// `ScrollArea` do Radix, e não o elemento (o Radix é quem tem o `scrollTop`).
// Sem o stub, clicar num item do sumário sobe um unhandled error do dispatch do
// React: os testes passam e a suíte sai com código 1, que é exatamente o ruído
// que o bloco acima existe para não ter.
if (typeof Element !== "undefined" && typeof Element.prototype.scrollTo !== "function") {
  Element.prototype.scrollTo = () => {};
}

// jsdom gap: useIsMobile (@aira/ui) calls window.matchMedia. Default mock
// retorna desktop (matches=false), suficiente pra todos os testes atuais.
// Testes que precisam simular mobile podem mockar `window.matchMedia` via vi.spyOn.
if (typeof window !== "undefined" && typeof window.matchMedia !== "function") {
  window.matchMedia = (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }) as unknown as MediaQueryList;
}

// ⚠ jsdom gap SEM shim possível, registrado para quem esbarrar nele: o
// `MouseEvent` que o user-event dispara nasce com `view: null` — e o user-event
// grava esse `view` como propriedade PRÓPRIA do evento, não configurável, então
// nem um getter no `UIEvent.prototype` o corrige. O d3-zoom por baixo do React
// Flow lê `event.view.document` no `mousedown` do pane, e um clique que
// borbulhe até lá sai como *unhandled error* ("Cannot read properties of null
// (reading 'document')") — suíte verde, exit code 1. A saída está do lado do
// canvas: todo node do compor leva a classe `nopan` do RF, que faz o filtro do
// zoom devolver antes de chegar ao d3-drag. Teste que precise clicar no FUNDO
// do canvas não deve usar `user.click` no pane — dispare o evento que quer
// diretamente (teclado no `document`, por exemplo).

// O storage zera a cada teste, como a tela que se abre num navegador limpo: a
// coluna das bibliotecas lembra no `localStorage` se foi aberta (`Moldura.tsx`,
// 20/10), e sem isto o teste que a abre deixava o seguinte com ela aberta.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
});
