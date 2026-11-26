import { Tags } from 'aws-cdk-lib';
import type { IConstruct } from 'constructs';

export interface CommonTagsProps {
  environment: string;
  costCenter: string;
}

/**
 * Aplica as tags obrigatórias (Project=aira, Environment, ManagedBy=cdk, CostCenter)
 * em toda a árvore a partir do scope recebido. Chamado uma vez por stack.
 */
export function applyCommonTags(scope: IConstruct, props: CommonTagsProps): void {
  Tags.of(scope).add('Project', 'aira');
  Tags.of(scope).add('Environment', props.environment);
  Tags.of(scope).add('ManagedBy', 'cdk');
  Tags.of(scope).add('CostCenter', props.costCenter);
  Tags.of(scope).add('aira-v2', 'true');
}
