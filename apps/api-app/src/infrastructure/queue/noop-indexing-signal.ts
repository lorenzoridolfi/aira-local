import { Injectable } from '@nestjs/common';
import type { IndexingSignalPort } from '../../application/ports/indexing-signal.port';

@Injectable()
export class NoopIndexingSignal implements IndexingSignalPort {
  notifyWork(): void {
    // No-op intencional: implementação nula do IndexingSignalPort usada quando
    // não há sinalização de fila a fazer (ex.: ambiente sem worker de indexação).
  }
}
