import { Global, Module } from '@nestjs/common';
import { DocumentEventBus } from './document-event-bus';

@Global()
@Module({
  providers: [DocumentEventBus],
  exports: [DocumentEventBus],
})
export class EventsModule {}
