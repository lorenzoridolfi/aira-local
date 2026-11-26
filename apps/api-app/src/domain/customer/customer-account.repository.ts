import type { CustomerAccount, CustomerStatus } from './customer-account.entity';

export interface CustomerAccountRepository {
  findAll(): Promise<CustomerAccount[]>;
  findById(id: string): Promise<CustomerAccount | null>;
  existsBySlug(slug: string): Promise<boolean>;
  save(customer: CustomerAccount): Promise<void>;
  disableWithUsers(customerId: string): Promise<void>;
  /** Desfaz o `disableWithUsers` sem reativar quem foi desativado um a um. `status`
      é o que o `CustomerAccount.enable` decidiu. */
  enableWithUsers(customerId: string, status: CustomerStatus): Promise<void>;
  /** Exclusão lógica: `deleted_at` no cliente e o acesso dos usuários dele cortado. */
  softDeleteWithUsers(customerId: string): Promise<void>;
}

export const CUSTOMER_ACCOUNT_REPOSITORY = Symbol('CustomerAccountRepository');
