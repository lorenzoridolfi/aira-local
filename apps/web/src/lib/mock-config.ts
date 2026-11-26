// Config runtime da camada de mock (DEV-only — só consultada dentro do branch
// USE_MOCKS do apiFetch). Permite simular latência e falha SEM rebuild, para
// QA de estados de loading/erro que os mocks instantâneos escondem.
//
// Como usar no navegador (dev):
//   localStorage.aira_mock_delay = 1500   // 1,5s de latência em toda chamada mockada
//   localStorage.aira_mock_error = 0.3    // 30% das chamadas mockadas falham (500)
//   localStorage.aira_mock_error = 1      // sempre falha
// Ou via query string (aplicada no load): ?mockDelay=1500&mockError=0.3
// Limpar: localStorage.removeItem('aira_mock_delay')

function readNumber(qsKey: string, lsKey: string, fallback: number): number {
  if (typeof window === "undefined") return fallback;
  const qs = new URLSearchParams(window.location.search).get(qsKey);
  const ls = window.localStorage.getItem(lsKey);
  const raw = qs ?? ls;
  if (raw == null) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

/** Latência (ms) aplicada quando um mock casa. Default 200. */
export function mockDelayMs(): number {
  return Math.max(0, readNumber("mockDelay", "aira_mock_delay", 200));
}

/** Probabilidade (0..1) de uma chamada mockada falhar com 500. Default 0. */
export function mockErrorRate(): number {
  const r = readNumber("mockError", "aira_mock_error", 0);
  return Math.min(1, Math.max(0, r));
}
