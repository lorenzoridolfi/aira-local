/**
 * Duplos de `fetch` para a suíte do web.
 *
 * POR QUE ESTE ARQUIVO EXISTE: `jsonResponse` estava redefinido à mão em 10
 * arquivos de teste, em QUATRO formas incompatíveis entre si:
 *
 *   A (4×) `jsonResponse(body)`                    — ok/status fixos em true/200
 *   B (3×) `jsonResponse(body, ok = true, status)` — 2º argumento é o `ok`
 *   C (2×) `jsonResponse(data, status = 200)`      — 2º argumento é o STATUS
 *   D (1×) `jsonResponse(status, body, ok, len)`   — ordem invertida, expõe `text()`
 *
 * ⚠️ B e C são a mesma chamada com significados opostos: `jsonResponse(data, 500)`
 * pede status 500 em C e, em B, define `ok = 500` — que é truthy, então a
 * resposta continua "bem-sucedida" e o teste passa pelo ramo errado sem nenhum
 * sinal. É por isso que o helper abaixo NÃO tem segundo argumento posicional:
 * quem copiar uma chamada de um arquivo para outro não consegue errar em
 * silêncio.
 *
 * ESCOPO: este módulo cobre as formas A e B (7 dos 10 arquivos). As formas C e D
 * ficam onde estão — C devolve um `Response` NATIVO (não o objeto duck-typed
 * daqui) e D tem contrato próprio com `text()` e `content-length`. Convergi-las
 * mexeria em teste que já passa, sem ganhar cobertura.
 *
 * Vive em `src/test/` porque este diretório está fora do denominador de
 * cobertura nas DUAS configurações (`vitest.config.ts` e
 * `sonar-project.properties`) — helper de teste não infla nem desinfla a métrica.
 */
import { vi } from "vitest";

interface JsonResponseInit {
  /** Default `true`. Passe `false` para exercitar o ramo de erro do consumidor. */
  ok?: boolean;
  /** Default `200`. */
  status?: number;
}

/**
 * Resposta duck-typed com `json()` — a forma que os hooks deste projeto
 * consomem. Não é um `Response` nativo: os testes existentes fazem
 * `as unknown as Response` justamente porque só `ok`, `status`, `headers` e
 * `json` são exercitados.
 */
export function jsonResponse(body: unknown, init: JsonResponseInit = {}): Response {
  const { ok = true, status = 200 } = init;
  return {
    ok,
    status,
    headers: new Headers(),
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

/**
 * Atalho para o ramo de erro. `ok` é derivado do status pela mesma regra do
 * `Response` nativo (2xx é sucesso), então `errorResponse(500)` não pode
 * acidentalmente virar uma resposta bem-sucedida.
 */
export function errorResponse(status: number, body: unknown = {}): Response {
  return jsonResponse(body, { ok: status >= 200 && status < 300, status });
}

/**
 * Instala um `globalThis.fetch` que devolve as respostas na ordem dada, uma por
 * chamada. Devolve o mock para asserção sobre URL e init.
 *
 * Esgotadas as respostas, chamadas seguintes REJEITAM com mensagem explícita.
 * O default do `vi.fn()` seria `undefined`, e o consumidor quebraria em
 * `Cannot read properties of undefined (reading 'ok')` — erro que aponta para o
 * código de produção quando o defeito está na montagem do teste.
 */
export function fetchSequence(...responses: Response[]) {
  let call = 0;
  const mock = vi.fn(() => {
    const next = responses[call];
    call += 1;
    if (!next) {
      return Promise.reject(
        new Error(
          `fetchSequence: chamada ${call} de fetch sem resposta correspondente ` +
            `(foram enfileiradas ${responses.length}).`,
        ),
      );
    }
    return Promise.resolve(next);
  });
  globalThis.fetch = mock as unknown as typeof fetch;
  return mock;
}
