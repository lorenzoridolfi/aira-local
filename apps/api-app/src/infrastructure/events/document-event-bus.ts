import { Injectable } from '@nestjs/common';
import { EventEmitter } from 'node:events';

export interface DocumentStatusEvent {
  documentId: string;
  status: 'PROCESSING' | 'INDEXED' | 'FAILED';
  workspaceId: string;
}

@Injectable()
export class DocumentEventBus {
  private readonly emitter = new EventEmitter();

  emit(event: 'status', payload: DocumentStatusEvent): void {
    this.emitter.emit('document:status', payload);
  }

  on(event: 'status', listener: (payload: DocumentStatusEvent) => void): void {
    this.emitter.on('document:status', listener);
  }

  off(event: 'status', listener: (payload: DocumentStatusEvent) => void): void {
    this.emitter.off('document:status', listener);
  }
}
