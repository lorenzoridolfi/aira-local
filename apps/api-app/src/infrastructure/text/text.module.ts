import { Module } from '@nestjs/common';
import { textractClientProvider } from './textract-client.provider';
import { TextractAdapter } from './textract.adapter';
import { PdfParseAdapter } from './pdf-parse.adapter';
import { TextChunker } from './text-chunker';
import { TEXT_EXTRACTOR_PORT } from '../../application/ports/text-extractor.port';
import { StorageModule } from '../storage/storage.module';
import { env } from '../../config/env';

@Module({
  imports: [StorageModule],
  providers: [
    textractClientProvider,
    TextChunker,
    {
      provide: TEXT_EXTRACTOR_PORT,
      useClass: env.TEXTRACT_FALLBACK_LOCAL ? PdfParseAdapter : TextractAdapter,
    },
  ],
  exports: [TEXT_EXTRACTOR_PORT, TextChunker],
})
export class TextModule {}
