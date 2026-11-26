/**
 * Módulo-ponte entre o mundo puro de módulos (api.ts e os services que o
 * consomem) e o AuthProvider (Context React), que é quem de fato sabe
 * renovar a sessão do usuário.
 *
 * Este módulo NÃO importa React nem api.ts — apenas guarda uma referência
 * de função e coalesce chamadas concorrentes de refresh numa única
 * promise "em voo" (single-flight).
 */

type RefreshHandler = () => Promise<string | null>;

let refreshHandler: RefreshHandler | null = null;
let inFlightRefresh: Promise<string | null> | null = null;

export function setAuthRefreshHandler(fn: RefreshHandler | null): void {
  refreshHandler = fn;
}

export function requestSingleFlightRefresh(): Promise<string | null> {
  if (!refreshHandler) {
    return Promise.resolve(null);
  }

  // Comparação explícita com null: uma Promise é sempre truthy, e testá-la como booleano
  // é o padrão que costuma denunciar um `await` esquecido. Aqui a intenção é só verificar
  // presença — a promise em voo é devolvida de propósito, sem await (single-flight).
  if (inFlightRefresh !== null) {
    return inFlightRefresh;
  }

  const handler = refreshHandler;
  const promise = handler().finally(() => {
    if (inFlightRefresh === promise) {
      inFlightRefresh = null;
    }
  });

  inFlightRefresh = promise;
  return promise;
}
