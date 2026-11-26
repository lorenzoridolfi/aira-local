export interface DocumentUrlPort {
  generateSignedUrl(bucket: string, key: string): Promise<string>;
}

export const DOCUMENT_URL_PORT = Symbol('DocumentUrlPort');
