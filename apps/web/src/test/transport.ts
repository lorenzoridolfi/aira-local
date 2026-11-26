/**
 * Duplos para os três seams de transporte do `apps/web`.
 *
 * Os hooks de transporte não compartilham um mecanismo comum — cada um conversa
 * com o mundo por uma via diferente, e é por isso que existem três duplos aqui e
 * não um:
 *
 *   `use-workspace-websocket` → `new WebSocket(url)` DIRETO   → `FakeWebSocket`
 *   `use-chat-websocket`      → `io()` de `socket.io-client`  → `fakeSocketIo()`
 *   `use-document-sse`        → `connectDocumentSse` (serviço) → `sseDouble()`
 *
 * Todos permitem disparar abertura, mensagem, erro e fechamento à mão, e todos
 * registram se o encerramento foi chamado — porque o caminho que mais quebra em
 * produção é o cleanup no unmount, e ele é invisível num teste de caminho feliz.
 *
 * Vive em `src/test/`, fora do denominador de cobertura nas duas configurações.
 */
import { vi, type Mock } from "vitest";

/**
 * ⚠️ NÃO usar `Array.prototype.at()` neste projeto: a `lib` do tsconfig é
 * `ES2021` e `.at()` é ES2022 — passa no vitest (que roda em Node 24) e falha
 * só no `pnpm typecheck`, longe de quem escreveu. Mesma classe de armadilha do
 * `replaceAll`, que já custou uma rodada aqui. Índice explícito resolve.
 */
function last<T>(items: T[]): T | undefined {
  return items.length > 0 ? items[items.length - 1] : undefined;
}

/* ────────────────────────────── WebSocket nativo ───────────────────────────── */

/**
 * Duplo de `WebSocket` para hooks que fazem `new WebSocket(url)`.
 *
 * ⚠️ `close()` NÃO dispara `onclose` sozinho, ao contrário do `WebSocket` real
 * (que o faz de forma assíncrona). É deliberado: `use-workspace-websocket`
 * agenda RECONEXÃO dentro de `onclose`, então um `close()` que emitisse o evento
 * transformaria todo unmount em reconexão agendada e o teste mediria um
 * comportamento que a produção não tem. Para exercitar o caminho de reconexão,
 * chame `emitClose()` explicitamente.
 *
 * ⚠️ O hook anula os handlers ANTES de chamar `close()` no cleanup — é assim que
 * ele evita a reconexão ao desmontar. `closed` registra a chamada de qualquer
 * forma, e é isso que prova o cleanup.
 */
export class FakeWebSocket {
  /** Toda instância criada, na ordem. A última é a mais recente. */
  static instances: FakeWebSocket[] = [];

  onopen: (() => void) | null = null;
  onmessage: ((evt: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;

  /** `close()` foi chamado ao menos uma vez. */
  closed = false;
  /** Payloads passados a `send()`, na ordem. */
  sent: string[] = [];

  constructor(readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  close() {
    this.closed = true;
  }

  send(data: string) {
    this.sent.push(data);
  }

  /* — disparadores manuais — */

  emitOpen() {
    this.onopen?.();
  }

  /** Serializa por conveniência: o hook faz `JSON.parse(evt.data)`. */
  emitMessage(payload: unknown) {
    this.onmessage?.({ data: typeof payload === "string" ? payload : JSON.stringify(payload) });
  }

  emitError() {
    this.onerror?.();
  }

  emitClose() {
    this.onclose?.();
  }
}

/**
 * Instala `FakeWebSocket` como `globalThis.WebSocket` e zera o registro de
 * instâncias. Devolve um acessório para a instância corrente.
 *
 * Chamar no `beforeEach`. `vi.stubGlobal` é desfeito por `vi.unstubAllGlobals()`;
 * o `afterEach` global do `src/test/setup.ts` roda `vi.restoreAllMocks()`, que
 * NÃO desfaz stub de global — por isso `installFakeWebSocket` re-instala em vez
 * de assumir estado limpo.
 */
export function installFakeWebSocket() {
  FakeWebSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeWebSocket);
  return {
    /** A instância mais recente. Lança se o hook ainda não conectou — falha explícita vale mais que `undefined` propagando. */
    get current(): FakeWebSocket {
      const ws = last(FakeWebSocket.instances);
      if (!ws) throw new Error("installFakeWebSocket: nenhum WebSocket foi criado ainda.");
      return ws;
    },
    get all() {
      return FakeWebSocket.instances;
    },
  };
}

/* ──────────────────────────────── socket.io ────────────────────────────────── */

export interface FakeSocket {
  // Tipos explícitos, não `ReturnType<typeof vi.fn>`: sem argumento de tipo o
  // `vi.fn` resolve para `Mock<Procedure | Constructable>`, que o TS considera
  // NÃO chamável — `socket.on(...)` vira erro TS2348 no typecheck.
  on: Mock<(event: string, cb: (payload: never) => void) => void>;
  emit: Mock<(event: string, payload?: unknown) => void>;
  disconnect: Mock<() => void>;
  /**
   * `use-chat-websocket` chama isto no cleanup ANTES do `disconnect`. Sem o
   * método o duplo lança e o teste de unmount morre com um erro que não tem
   * nada a ver com o que ele mede. (Descoberto ao validar contra o hook real.)
   */
  removeAllListeners: Mock<() => void>;
  /**
   * O socket.io real expõe `connected`, e `sendMessage` decide entre emitir
   * agora ou enfileirar lendo esta propriedade. `emitServer('connect')` a liga
   * automaticamente; `disconnect()` a desliga.
   */
  connected: boolean;
  /** Dispara um evento vindo do servidor para todos os listeners registrados. */
  emitServer: (event: string, payload?: unknown) => void;
  /** `disconnect()` foi chamado. */
  readonly disconnected: boolean;
}

/**
 * Duplo do socket devolvido por `io()`. Use dentro do factory do `vi.mock`:
 *
 *   const socket = fakeSocketIo();
 *   vi.mock("socket.io-client", () => ({ io: () => socket }));
 *
 * ⚠️ O factory do `vi.mock` é içado acima dos imports, então ele não pode
 * referenciar uma variável do módulo. O padrão que funciona é `vi.hoisted`:
 *
 *   const { socket } = vi.hoisted(() => ({ socket: fakeSocketIo() }));
 *
 * — mas `fakeSocketIo` também precisaria estar disponível no içamento. Na
 * prática, declare o duplo dentro do próprio `vi.hoisted` ou use
 * `vi.mocked(io).mockReturnValue(socket)` depois do import, que é o caminho sem
 * armadilha.
 */
export function fakeSocketIo(): FakeSocket {
  const listeners = new Map<string, ((payload: unknown) => void)[]>();
  let disconnected = false;

  const on: FakeSocket["on"] = vi.fn((event: string, cb: (payload: never) => void) => {
    const list = listeners.get(event) ?? [];
    list.push(cb as (payload: unknown) => void);
    listeners.set(event, list);
  });

  const socket: FakeSocket = {
    on,
    emit: vi.fn(),
    removeAllListeners: vi.fn(() => {
      listeners.clear();
    }),
    disconnect: vi.fn(() => {
      disconnected = true;
      socket.connected = false;
    }),
    connected: false,
    emitServer(event, payload) {
      // `connect`/`disconnect` do socket.io mexem no estado da conexão além de
      // notificar os listeners — espelhar isso é o que faz `sendMessage`
      // escolher entre emitir e enfileirar como escolheria em produção.
      if (event === "connect") socket.connected = true;
      if (event === "disconnect") socket.connected = false;
      for (const cb of listeners.get(event) ?? []) cb(payload);
    },
    get disconnected() {
      return disconnected;
    },
  };
  return socket;
}

/* ─────────────────────────────────── SSE ───────────────────────────────────── */

interface SseConnectArgs {
  onEvent: (event: unknown) => void;
  onError?: () => void;
  signal?: AbortSignal;
}

/**
 * Duplo de `connectDocumentSse`. Captura os callbacks da chamada para que o
 * teste dirija o stream.
 *
 * `aborted` lê o `AbortSignal` que o hook passou — é o que prova o cleanup, já
 * que o hook cancela abortando o controller, não fechando um socket.
 */
export function sseDouble() {
  const calls: SseConnectArgs[] = [];
  const encerrar: (() => void)[] = [];

  /**
   * ⚠️ A promessa fica PENDENTE de propósito. O `connectDocumentSse` real só
   * resolve quando o stream ACABA, e `use-document-sse` trata essa resolução
   * como "servidor encerrou" — agendando reconexão. Um duplo que resolvesse na
   * hora agendaria uma reconexão fantasma a cada conexão, e o teste de backoff
   * mediria o dobro das tentativas reais. Use `endStream()` para encerrar de
   * propósito. (Descoberto ao validar o duplo contra o hook, na T2.2.)
   */
  const connect = vi.fn((args: SseConnectArgs) => {
    calls.push(args);
    return new Promise<void>((resolve) => encerrar.push(resolve));
  });

  const lastCall = () => {
    const call = last(calls);
    if (!call) throw new Error("sseDouble: connectDocumentSse ainda não foi chamado.");
    return call;
  };

  return {
    connect,
    calls,
    emitEvent(event: unknown) {
      lastCall().onEvent(event);
    },
    emitError() {
      lastCall().onError?.();
    },
    /**
     * Encerra o stream corrente resolvendo a promessa de `connect` — é o que o
     * serviço real faz quando o servidor fecha a conexão.
     */
    endStream() {
      const resolve = last(encerrar);
      if (!resolve) throw new Error("sseDouble: não há stream aberto para encerrar.");
      resolve();
    },
    /** O signal da conexão corrente foi abortado (cleanup do hook). */
    get aborted() {
      return lastCall().signal?.aborted ?? false;
    },
  };
}
