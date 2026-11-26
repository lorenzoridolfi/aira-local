import { useAuth } from "@/providers/AuthProvider";

export function useUserAvatar() {
  const { user } = useAuth();

  const userName = user?.name || "Minha Conta";
  const userEmail = user?.email || "user@aira.ai";
  const avatarSeed = encodeURIComponent(userName);
  // Foto do Google (login SSO) quando houver; senão, avatar gerado pelo nome.
  const userImg =
    user?.avatarUrl ||
    `https://api.dicebear.com/9.x/open-peeps/svg?seed=${avatarSeed}&backgroundColor=b6e3f4,c0aede,d1d4f9,ffd5dc,ffdfbf`;
  const avatarInitials =
    user?.avatarInitials || userName.substring(0, 2).toUpperCase();

  return { userName, userEmail, userImg, avatarInitials };
}
