export interface StepFunctionsPort {
  startExecution(stateMachineArn: string, input: Record<string, unknown>): Promise<string>;
}

export const STEP_FUNCTIONS_PORT = Symbol('StepFunctionsPort');
