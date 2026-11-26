import { describe, it, expect } from "vitest";
import { GLOSSARY, GLOSSARY_PHRASES } from "./glossary";

describe("GLOSSARY", () => {
  it("termos preservam capitalização do produto", () => {
    expect(GLOSSARY.PERSONAS).toBe("Personas");
    expect(GLOSSARY.QUALI).toBe("Quali");
    expect(GLOSSARY.ESPACO).toBe("Espaço");
    expect(GLOSSARY.ESPACOS).toBe("Espaços");
  });

  it("frases montadas combinam sentence case com termos do glossário", () => {
    expect(GLOSSARY_PHRASES.MINHAS_PERSONAS).toBe("Minhas Personas");
    expect(GLOSSARY_PHRASES.PESQUISA_QUALI).toBe("Pesquisa Quali");
    expect(GLOSSARY_PHRASES.INICIAR_PESQUISA_QUALI).toBe("Iniciar pesquisa Quali");
    expect(GLOSSARY_PHRASES.ENVIAR_AO_ESPACO).toBe("Enviar ao Espaço");
    expect(GLOSSARY_PHRASES.CRIAR_NOVO_ESPACO).toBe("Criar novo Espaço");
    expect(GLOSSARY_PHRASES.BUSCAR_ESPACOS).toBe("Buscar Espaços...");
  });
});
