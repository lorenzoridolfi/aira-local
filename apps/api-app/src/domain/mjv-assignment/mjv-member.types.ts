export interface MjvMemberProps {
  id: string;
  email: string;
  name: string;
  appRole: string;
  status: string;
  createdAt: Date;
  lastAccessAt: Date | null;
}
