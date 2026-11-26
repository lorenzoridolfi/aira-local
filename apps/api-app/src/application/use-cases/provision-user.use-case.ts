import { Injectable } from '@nestjs/common';
import { UserRepository } from '../../infrastructure/prisma/user.repository';

export interface ProvisionUserInput {
  keycloakId: string;
  email: string;
  name: string;
  appRole?: string;
  avatarUrl?: string;
}

@Injectable()
export class ProvisionUserUseCase {
  constructor(private readonly userRepository: UserRepository) {}

  async execute(input: ProvisionUserInput) {
    return this.userRepository.upsert(input);
  }
}
