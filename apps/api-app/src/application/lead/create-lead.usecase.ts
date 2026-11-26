import { Injectable, Inject } from '@nestjs/common';
import { Lead } from '../../domain/lead/lead.entity';
import { LeadRepository, LEAD_REPOSITORY } from '../../domain/lead/lead.repository';

export interface CreateLeadInput {
  tenantId: string;
  name: string;
  email: string;
  sessionId: string;
  sourceType?: string;
  createdBySub?: string | null;
}

export interface CreateLeadOutput {
  id: string;
}

@Injectable()
export class CreateLeadUseCase {
  constructor(
    @Inject(LEAD_REPOSITORY) private readonly leadRepo: LeadRepository,
  ) {}

  async execute(input: CreateLeadInput): Promise<CreateLeadOutput> {
    const lead = Lead.create(input);
    await this.leadRepo.save(lead);
    return { id: lead.id };
  }
}
