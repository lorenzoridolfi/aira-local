import type { Lead } from './lead.entity';

export interface LeadRepository {
  save(lead: Lead): Promise<void>;
}

export const LEAD_REPOSITORY = Symbol('LeadRepository');
