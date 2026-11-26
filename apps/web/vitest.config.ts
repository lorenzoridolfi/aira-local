/// <reference types="vitest" />
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    // Espelha o dedupe do vite.config.js (build/dev): só React. Radix vem
    // indireto via @aira/ui e resolve do node_modules do próprio pacote —
    // dedupá-lo aqui forçava resolução na raiz apps/web (onde não existe) e
    // quebrava todo teste de componente com dialog/dropdown.
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@aira/ui": path.resolve(__dirname, "./node_modules/@aira/ui/src"),
    },
  },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: false,
    include: ["src/**/*.test.{ts,tsx}"],
    // O default do vitest é 5000 — o MESMO valor que os `findBy(..., { timeout:
    // 5000 })` dos testes de readout usam para esperar o chunk `React.lazy`.
    // Com os dois orçamentos iguais, o interno nunca podia ser gasto: o relógio
    // do teste começa antes (render + montagem) e vencia primeiro, então a
    // espera "folgada" que aqueles testes declaram era letra morta e eles
    // falhavam de forma intermitente na suíte completa — só na completa, porque
    // isolados o transform é rápido e a espera nem chega perto do teto.
    //
    // A regra que isto restaura: o timeout do TESTE tem de ser maior que a
    // maior espera declarada DENTRO dele. 15000 é 3× o teto interno de 5000.
    //
    // Não confundir com o `--testTimeout=30000` do script `test:coverage`: lá o
    // número é maior porque a instrumentação do v8 soma custo por arquivo.
    testTimeout: 15000,
    coverage: {
      provider: "v8",
      // lcov é o formato que o sonar-scanner lê (sonar.javascript.lcov.reportPaths).
      reporter: ["text-summary", "lcov"],
      // Sem isto, UMA falha na suíte apaga o relatório inteiro e o CI publica 0%.
      reportOnFailure: true,
      // include explícito para que arquivo sem teste nenhum entre como 0%, e não
      // fique fora da conta — o v8 só instrumenta o que foi importado.
      include: ["src/**/*.{ts,tsx}"],
      // Espelha `sonar.coverage.exclusions` do sonar-project.properties. Manter
      // os dois em sincronia é o que faz o número local prever o do painel.
      // `components/ui` são primitivos shadcn/Radix vendorizados.
      exclude: [
        "src/**/*.test.{ts,tsx}",
        "src/test/**",
        "src/mocks/**",
        "src/components/ui/**",
        "src/**/*.d.ts",
      ],
      // Trava de regressão (spec sonar-web-cobertura-gate-80, COVW-06).
      //
      // POR QUE EXISTE: a análise do Sonar só roda a partir de `homolog`, e no
      // buildspec a suíte é deliberadamente NÃO bloqueante
      // (`|| echo "[buildspec] AVISO..."`). Sem trava local, uma queda de
      // cobertura só aparece no painel — depois de merge, e sem dono.
      //
      // OS NÚMEROS: medidos em 2026-08-05, MENOS ~1 ponto de folga para
      // variação natural entre execuções. Na medição: linhas 82,32%,
      // ramos 74,51%.
      //
      // ⚠️ ESTES NÚMEROS NÃO SÃO OS DO PAINEL, e a diferença tem duas causas
      // que se somam:
      //
      // 1. O limiar do vitest é POR MÉTRICA (linhas e ramos separados). O Sonar
      //    mede UM quociente sobre linhas + condições juntas.
      // 2. ⭐ O limiar roda sobre TUDO que o v8 instrumentou, **incluindo os 68
      //    arquivos de `packages/aira-ui/`** que entram pelo alias `@aira/ui` e
      //    que o Sonar ignora (`sonar.sources=src`). Eles são menos cobertos que
      //    o `src/`, então puxam o número para baixo: na mesma execução, ramos
      //    deram 74,51% aqui e 76,06% filtrando para `src/`.
      //
      // Quem quiser PREVER o painel usa `node scripts/dev/web-coverage-report.mjs`
      // (que filtra), nunca estes limiares. Aqui eles são só piso contra
      // regressão — e por isso são calibrados pela régua NÃO filtrada, que é a
      // que o vitest aplica.
      //
      // Ao subir a cobertura, SUBA o piso junto — um limiar que envelhece
      // abaixo da realidade deixa de proteger.
      //
      // ⚠️ EFEITO COLATERAL, e não é bug: o limiar é GLOBAL, então
      // `pnpm vitest run --coverage <um-arquivo>` passa a sair com código 1 —
      // um arquivo só cobre ~1% do projeto. Para medir um arquivo isolado
      // durante o desenvolvimento, use `--coverage.thresholds.lines=0
      // --coverage.thresholds.branches=0`, ou rode sem `--coverage` e meça
      // depois pelo relatório completo.
      thresholds: {
        lines: 81,
        branches: 73,
      },
    },
  },
});
