// Só os TIPOS do jest-dom. Arquivo `.d.ts` nunca é emitido nem executado, então
// este import não carrega o `dist/vitest.js` do jest-dom em runtime — que é
// justamente o que duplicaria a instância de vitest (ver src/test/setup.ts).
// O runtime é registrado lá, via `expect.extend` com o entrypoint `/matchers`;
// aqui vem só o `declare module "vitest"` que ensina `toBeInTheDocument` & cia.
// ao `Assertion` do vitest.
import "@testing-library/jest-dom/vitest";
