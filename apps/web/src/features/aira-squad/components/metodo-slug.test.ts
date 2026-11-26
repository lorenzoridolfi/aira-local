import { describe, it, expect } from "vitest";
import { slugDeMetodo } from "./metodo-slug";

/**
 * O endereço do método novo. É a única parte do cadastro que a pessoa não escreve, e o
 * reducer do estúdio RECUSA `method/create` com slug repetido — então uma colisão aqui
 * não daria erro, daria silêncio: o diálogo fecharia, o método entraria no repertório e
 * a biblioteca continuaria com o card do homônimo. É por isso que a desambiguação é
 * testada. Desde a T18 quem cadastra é a estante de Métodos, não a ficha do agente.
 */
describe("slugDeMetodo", () => {
  it("tira acento, caixa e símbolo do nome", () => {
    expect(slugDeMetodo("Mapa de tensões", [])).toBe("mapa-de-tensoes");
    expect(slugDeMetodo("SWOT / PESTEL", [])).toBe("swot-pestel");
    expect(slugDeMetodo("  Árvore de porquês  ", [])).toBe("arvore-de-porques");
  });

  it("numera a partir do segundo quando o slug já existe", () => {
    expect(slugDeMetodo("Brainstorming", ["brainstorming"])).toBe("brainstorming-2");
    expect(slugDeMetodo("Brainstorming", ["brainstorming", "brainstorming-2"])).toBe(
      "brainstorming-3",
    );
  });

  it("nome sem letra nem número não vira slug vazio", () => {
    expect(slugDeMetodo("···", [])).toBe("metodo");
  });
});
