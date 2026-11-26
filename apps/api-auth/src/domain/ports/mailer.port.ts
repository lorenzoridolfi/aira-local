export interface IMailerPort {
  sendPasswordResetEmail(to: string, resetLink: string): Promise<void>;
}
