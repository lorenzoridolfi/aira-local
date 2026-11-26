import { Controller, Query, Sse } from '@nestjs/common';
import { Observable, interval } from 'rxjs';
import { DocumentEventBus, type DocumentStatusEvent } from '../../infrastructure/events/document-event-bus';

interface MessageEvent {
  data: string;
}

const HEARTBEAT_MS = 15_000;

@Controller('documents')
export class DocumentEventsController {
  constructor(private readonly eventBus: DocumentEventBus) {}

  @Sse('events')
  events(@Query('workspaceId') workspaceId: string): Observable<MessageEvent> {
    return new Observable((subscriber) => {
      const listener = (event: DocumentStatusEvent) => {
        if (event.workspaceId === workspaceId) {
          subscriber.next({
            data: JSON.stringify({
              channel: `workspace:${workspaceId}`,
              event: 'document:status-changed',
              data: {
                documentId: event.documentId,
                status: event.status,
                workspaceId,
              },
            }),
          });
        }
      };

      this.eventBus.on('status', listener);

      const heartbeat = interval(HEARTBEAT_MS).subscribe(() => {
        subscriber.next({ data: '' });
      });

      return () => {
        this.eventBus.off('status', listener);
        heartbeat.unsubscribe();
      };
    });
  }
}
