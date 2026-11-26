import { Injectable } from '@nestjs/common';

export interface ChunkOptions {
  chunkSize?: number;
  chunkOverlap?: number;
  separators?: string[];
}

const DEFAULT_SEPARATORS = ['\n\n', '\n', '. ', ' ', ''];
const DEFAULT_CHUNK_SIZE = 1000;
const DEFAULT_CHUNK_OVERLAP = 200;

@Injectable()
export class TextChunker {
  chunk(text: string, options?: ChunkOptions): string[] {
    const chunkSize = options?.chunkSize ?? DEFAULT_CHUNK_SIZE;
    const overlap = options?.chunkOverlap ?? DEFAULT_CHUNK_OVERLAP;
    const separators = options?.separators ?? DEFAULT_SEPARATORS;

    return this.splitRecursive(text, separators, chunkSize, overlap);
  }

  private splitRecursive(
    text: string,
    separators: string[],
    chunkSize: number,
    overlap: number,
  ): string[] {
    if (text.length <= chunkSize) return [text];

    const separator = this.findBestSeparator(text, separators);
    const splits = separator === '' ? [text] : text.split(separator);

    const chunks: string[] = [];
    let current = '';

    for (const split of splits) {
      const candidate = current ? current + separator + split : split;

      if (candidate.length > chunkSize && current) {
        chunks.push(current.trim());
        const overlapText = current.slice(-overlap);
        current = overlapText + separator + split;
      } else {
        current = candidate;
      }
    }

    if (current.trim()) {
      chunks.push(current.trim());
    }

    return chunks.filter((c) => c.length > 0);
  }

  private findBestSeparator(text: string, separators: string[]): string {
    for (const sep of separators) {
      if (sep === '' || text.includes(sep)) return sep;
    }
    return '';
  }
}
