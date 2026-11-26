export interface TokenEntry {
  email: string;
  used: boolean;
  createdAt: number;
}

export interface IPasswordResetTokenPort {
  save(token: string, email: string): Promise<void>;
  findByToken(token: string): Promise<TokenEntry | null>;
  markAsUsed(token: string): Promise<void>;
}
