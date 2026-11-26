import { Controller, Logger, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { RecordLlmUsageUseCase } from '../../application/llm-usage/record-llm-usage.usecase';
import { Public } from '../../common/public.decorator';
import { ValidationError } from '../../domain/errors';
import { RecordLlmUsageSchema } from './dto/record-llm-usage.dto';

@Controller('internal/llm-usage')
@Public()
export class LlmUsageController {
  private readonly logger = new Logger(LlmUsageController.name);

  constructor(private readonly recordUsage: RecordLlmUsageUseCase) {}

  @Post()
  async record(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<{ created: boolean }> {
    const parsed = RecordLlmUsageSchema.safeParse(req.body);
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues[0]?.message ?? 'Payload inválido');
    }

    const result = await this.recordUsage.execute(parsed.data);
    res.status(result.created ? 201 : 200);
    this.logger.log({
      event: result.created ? 'usage_event_created' : 'usage_event_duplicate',
      event_key: parsed.data.event_key,
      tenant_id: parsed.data.tenant_id,
      correlation_id: parsed.data.correlation_id ?? null,
      operation: parsed.data.operation,
      provider: parsed.data.provider,
      model: parsed.data.model,
      total_tokens: parsed.data.total_tokens,
    });
    return result;
  }
}
