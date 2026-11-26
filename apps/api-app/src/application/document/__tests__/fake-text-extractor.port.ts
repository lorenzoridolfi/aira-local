import type { TextExtractorPort } from '../../ports/text-extractor.port';

export class FakeTextExtractorPort implements TextExtractorPort {
  result = 'Extracted text from PDF.\n\nThis is the second paragraph with more content.';
  shouldFail = false;

  async extract(_bucket: string, _key: string): Promise<string> {
    if (this.shouldFail) throw new Error('extraction failed');
    return this.result;
  }
}
