export interface GoogleUserInfo {
  sub: string;
  email: string;
  name: string;
  picture?: string;
  emailVerified: boolean;
  hostedDomain?: string;
}

export interface IGoogleAuthPort {
  verifyIdToken(idToken: string): Promise<GoogleUserInfo>;
}
