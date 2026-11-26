import { describe, expect, it } from "vitest";
import { ARTES, avatarDoId, corpoDoId, nomeDaArte } from "./avatar-library";

/* O manifesto promete arte; este teste cobra a promessa contra os arquivos que existem.
 *
 * É a rede do achado F-3: até 28/09 a biblioteca anunciava 57 avatares e renderizava 8
 * quebrados, porque a lista incluía artes do acervo do aira-v1 que nunca foram copiadas
 * para `public/`. Um manifesto sem esta verificação voltaria a poder mentir.
 *
 * ⚠ `import.meta.glob` e não `node:fs`: o tsconfig do web não inclui `@types/node`, e o
 * precedente do repositório é usar os recursos do Vite (ver `library-nav.test.ts`). O glob
 * é resolvido em tempo de build, então a lista abaixo É o conteúdo da pasta. */

const rostos = import.meta.glob("../../../../public/assets/experts-aira-squad/webp/avatars/*.webp");
const corpos = import.meta.glob("../../../../public/assets/experts-aira-squad/webp/*.webp");

const basename = (caminho: string) => caminho.slice(caminho.lastIndexOf("/") + 1);

const ROSTOS = new Set(Object.keys(rostos).map(basename));
const CORPOS = new Set(Object.keys(corpos).map(basename));

describe("manifesto de avatares", () => {
  it("a pasta não está vazia — se estiver, o glob quebrou e o resto é falso-positivo", () => {
    expect(ROSTOS.size).toBeGreaterThan(0);
    expect(CORPOS.size).toBeGreaterThan(0);
  });

  it("toda arte do manifesto tem o arquivo de rosto", () => {
    const semArquivo = ARTES.filter((a) => !ROSTOS.has(`${a.id}-avatar.webp`));
    expect(semArquivo.map((a) => a.id)).toEqual([]);
  });

  it("toda arte do manifesto tem o corpo inteiro ao lado", () => {
    const semCorpo = ARTES.filter((a) => !CORPOS.has(`${a.id}.webp`));
    expect(semCorpo.map((a) => a.id)).toEqual([]);
  });

  it("nenhum rosto em disco fica de fora do manifesto", () => {
    const noManifesto = new Set(ARTES.map((a) => a.id));
    const orfaos = [...ROSTOS]
      .map((f) => f.replace(/-avatar\.webp$/, ""))
      .filter((id) => !noManifesto.has(id));
    expect(orfaos).toEqual([]);
  });

  it("nenhum corpo em disco fica de fora do manifesto", () => {
    const noManifesto = new Set(ARTES.map((a) => a.id));
    const orfaos = [...CORPOS]
      .map((f) => f.replace(/\.webp$/, ""))
      .filter((id) => !noManifesto.has(id));
    expect(orfaos).toEqual([]);
  });

  it("os caminhos derivados apontam para dentro da pasta do acervo", () => {
    const [primeira] = ARTES;
    expect(avatarDoId(primeira.id)).toBe(
      `/assets/experts-aira-squad/webp/avatars/${primeira.id}-avatar.webp`,
    );
    expect(corpoDoId(primeira.id)).toBe(`/assets/experts-aira-squad/webp/${primeira.id}.webp`);
  });

  it("não há id repetido e a ordem é por código", () => {
    expect(new Set(ARTES.map((a) => a.id)).size).toBe(ARTES.length);
    const ids = ARTES.map((a) => a.id);
    expect(ids).toEqual([...ids].sort());
  });

  /* A regra de 05/10: nome genérico no arquivo, um dono por arte. */
  it("o código é h-NNN ou m-NNN, com a letra do sexo da figura", () => {
    const fora = ARTES.filter(
      (a) => !/^[hm]-\d{3}$/.test(a.id) || (a.id[0] === "h") !== (a.sexo === "Masculino"),
    );
    expect(fora.map((a) => a.id)).toEqual([]);
  });

  it("nenhum agente tem duas artes", () => {
    const donos = ARTES.flatMap((a) => (a.agente ? [a.agente.id] : []));
    const repetidos = donos.filter((id, i) => donos.indexOf(id) !== i);
    expect(repetidos).toEqual([]);
  });

  it("a arte com dono se mostra pelo nome do agente; a sem dono, pelo código", () => {
    const comDono = ARTES.find((a) => a.agente);
    const semDono = ARTES.find((a) => !a.agente);
    expect(comDono && nomeDaArte(comDono)).toBe(comDono?.agente?.nome);
    expect(semDono && nomeDaArte(semDono)).toBe(semDono?.id);
  });
});
