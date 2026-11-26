import { Inject, Injectable } from '@nestjs/common';
import { CUSTOMER_ACCOUNT_REPOSITORY } from '../../domain/customer/customer-account.repository';
import type { CustomerAccountRepository } from '../../domain/customer/customer-account.repository';
import { NotFoundError } from '../../domain/errors';
import { PrismaService } from '../../infrastructure/prisma/prisma.service';
import type { RecordLlmUsageDto } from '../../presentation/internal/dto/record-llm-usage.dto';

export interface RecordLlmUsageResult {
  created: boolean;
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
}

@Injectable()
export class RecordLlmUsageUseCase {
  constructor(
    @Inject(CUSTOMER_ACCOUNT_REPOSITORY)
    private readonly customers: CustomerAccountRepository,
    private readonly prisma: PrismaService,
  ) {}

  async execute(input: RecordLlmUsageDto): Promise<RecordLlmUsageResult> {
    if (!await this.customers.findById(input.tenant_id)) {
      throw new NotFoundError('Tenant não encontrado');
    }

    try {
      await this.prisma.withTenant(input.tenant_id, (tx) => tx.llmUsageEvent.create({
        data: {
          eventKey: input.event_key,
          providerResponseId: input.provider_response_id ?? null,
          tenantId: input.tenant_id,
          userId: input.user_id ?? null,
          correlationId: input.correlation_id ?? null,
          operation: input.operation,
          provider: input.provider,
          model: input.model,
          inputTokens: input.input_tokens,
          outputTokens: input.output_tokens,
          cachedTokens: input.cached_tokens ?? null,
          cacheWriteTokens: input.cache_write_tokens ?? null,
          reasoningTokens: input.reasoning_tokens ?? null,
          totalTokens: input.total_tokens,
          occurredAt: new Date(input.occurred_at),
        },
      }));
      return { created: true };
    } catch (error: unknown) {
      if (isUniqueConstraintError(error)) return { created: false };
      throw error;
    }
  }
}
