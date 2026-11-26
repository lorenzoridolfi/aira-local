export interface TextExtractorPort {
  extract(bucket: string, key: string): Promise<string>;
}

export const TEXT_EXTRACTOR_PORT = Symbol('TextExtractorPort');
