import type { MjvAssignment, MjvAssignmentProps } from './mjv-assignment.entity';
import type { MjvMemberProps } from './mjv-member.types';

export const MJV_ASSIGNMENT_REPOSITORY = Symbol('MjvAssignmentRepository');

export interface MjvAssignmentWithMember extends MjvAssignmentProps {
  mjvUser: MjvMemberProps;
}

export interface MjvAssignmentRepository {
  findAllByCustomer(customerId: string): Promise<MjvAssignmentWithMember[]>;
  findAllByMjvUser(mjvUserId: string): Promise<MjvAssignment[]>;
  findByUserAndCustomer(mjvUserId: string, customerId: string): Promise<MjvAssignment | null>;
  save(assignment: MjvAssignment): Promise<void>;
  existsAssignment(mjvUserId: string, customerId: string): Promise<boolean>;
  /** Desfaz a atribuição. `false` quando não havia atribuição a desfazer. */
  deleteByUserAndCustomer(mjvUserId: string, customerId: string): Promise<boolean>;
}
