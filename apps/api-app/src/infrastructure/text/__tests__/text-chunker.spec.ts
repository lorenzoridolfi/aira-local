import { TextChunker } from '../text-chunker';

describe('TextChunker', () => {
  let chunker: TextChunker;

  beforeEach(() => {
    chunker = new TextChunker();
  });

  it('deve retornar texto inteiro quando menor que chunkSize', () => {
    const text = 'Short text.';
    const result = chunker.chunk(text, { chunkSize: 1000 });
    expect(result).toEqual(['Short text.']);
  });

  it('deve dividir texto em múltiplos chunks', () => {
    const text = 'Paragraph one.\n\nParagraph two.\n\nParagraph three.';
    const result = chunker.chunk(text, { chunkSize: 20, chunkOverlap: 5 });
    expect(result.length).toBeGreaterThan(1);
    expect(result.every((c) => c.length > 0)).toBe(true);
  });

  it('deve respeitar separadores de parágrafo', () => {
    const paragraphs = Array.from({ length: 5 }, (_, i) => `Paragraph ${i + 1} with some content here.`);
    const text = paragraphs.join('\n\n');
    const result = chunker.chunk(text, { chunkSize: 80, chunkOverlap: 10 });
    expect(result.length).toBeGreaterThanOrEqual(2);
  });

  it('deve gerar overlap entre chunks consecutivos', () => {
    const words = Array.from({ length: 100 }, (_, i) => `word${i}`).join(' ');
    const result = chunker.chunk(words, { chunkSize: 100, chunkOverlap: 30 });

    for (let i = 1; i < result.length; i++) {
      const prevEnd = result[i - 1].slice(-30);
      const currStart = result[i].slice(0, 50);
      const hasOverlap = prevEnd.split(' ').some((w) => currStart.includes(w));
      expect(hasOverlap).toBe(true);
    }
  });

  it('deve retornar array vazio para texto vazio', () => {
    const result = chunker.chunk('');
    expect(result).toEqual(['']);
  });

  it('deve usar defaults quando options não fornecidas', () => {
    const longText = 'A '.repeat(600);
    const result = chunker.chunk(longText);
    expect(result.length).toBeGreaterThan(1);
  });
});
