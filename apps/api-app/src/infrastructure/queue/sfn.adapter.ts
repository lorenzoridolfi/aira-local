import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';
import { SFN_CLIENT } from './sfn-client.provider';
import type { StepFunctionsPort } from '../../application/ports/step-functions.port';

@Injectable()
export class SfnAdapter implements StepFunctionsPort {
  constructor(@Inject(SFN_CLIENT) private readonly client: SFNClient) {}

  async startExecution(stateMachineArn: string, input: Record<string, unknown>): Promise<string> {
    const executionName = `vectorize-${randomUUID()}`;
    const result = await this.client.send(
      new StartExecutionCommand({
        stateMachineArn,
        name: executionName,
        input: JSON.stringify(input),
      }),
    );
    return result.executionArn ?? executionName;
  }
}
