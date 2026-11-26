import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { VectorsModule } from '../../infrastructure/vectors/vectors.module';
import { RedisModule } from '../../infrastructure/redis/redis.module';
import { ChatGateway } from './chat.gateway';
import { ChatController } from './chat.controller';
import { ChatService } from '../../application/chat/chat.service';
import { ChatResponseUseCase } from '../../application/chat/chat-response.usecase';
import { LLM_PORT } from '../../application/ports/llm.port';
import { createLlmAdapter } from '../../infrastructure/llm/llm.factory';

@Module({
  imports: [PrismaModule, VectorsModule, RedisModule],
  controllers: [ChatController],
  providers: [
    ChatGateway,
    ChatService,
    ChatResponseUseCase,
    { provide: LLM_PORT, useFactory: createLlmAdapter },
  ],
})
export class ChatModule {}
