import { useState } from "react";
import { useNavigate } from "react-router";
import {
  Settings, Languages, SwatchBook, Sun, Moon, Check, LogOut
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@aira/ui/components/avatar";
import { AvatarItem } from "@aira/ui/components/avatar-item";
import { Button } from "@aira/ui/components/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuTrigger, DropdownMenuSub, DropdownMenuSubTrigger,
  DropdownMenuSubContent, DropdownMenuPortal
} from "@aira/ui/components/dropdown-menu";
import { useTheme } from "@/providers/ThemeProvider";
import { useLanguage, type Language } from "@/providers/LanguageProvider";
import { useAuth, useIsMjvAdmin } from "@/providers/AuthProvider";
import { canAccessSettings } from "@/providers/app-role";
import { useUserAvatar } from "@/hooks/use-user-avatar";
import { MjvLogo } from "@aira/ui/components/mjv-logo";

interface UserMenuProps {
  collapsed?: boolean;
}

export function UserMenu({ collapsed = false }: UserMenuProps) {
  const { logout, user } = useAuth();
  const navigate = useNavigate();
  const { isDarkMode, toggleTheme } = useTheme();
  const { language, setLanguage, getLanguageLabel } = useLanguage();
  const avatar = useUserAvatar();
  // Identidade de marca MJV (logo + "MJV innovation") é só pro mjv-admin —
  // representa o "Admin MJV" como entidade. mjv-member mostra a própria
  // identidade (nome/email/avatar) igual customer-*.
  const isMjvAdmin = useIsMjvAdmin();
  // Com foto do Google (login SSO), o mjv-admin aparece como ele mesmo — foto,
  // nome e e-mail, como qualquer usuário. A marca MJV fica só para quem não
  // tem foto (ex.: login por senha).
  const mostraMarcaMjv = isMjvAdmin && !user?.avatarUrl;
  const [menuOpen, setMenuOpen] = useState(false);
  // "Configurações" abre `/settings?tab=profile`. O item só aparece para quem o
  // `RequireSettingsAccess` deixa entrar ali — hoje, todos menos o
  // customer-member (spec `settings-somente-mjv-admin`, SET-05). Perguntar ao
  // mesmo predicado do guard, em vez de repetir a lista de roles, impede que o
  // menu ofereça um link que desloga.
  const podeAbrirConfiguracoes = canAccessSettings(user?.appRole, "/settings", "profile");

  const avatarColorClass = "bg-secondary text-secondary-foreground";

  const userName = mostraMarcaMjv ? "MJV innovation" : avatar.userName;
  const userEmail = mostraMarcaMjv ? "mjvinnovation.com" : avatar.userEmail;
  const { userImg, avatarInitials } = avatar;

  const renderIdentity = (size: "sm" | "md") => {
    const cls = size === "sm" ? "size-7" : "h-8 w-8";
    if (mostraMarcaMjv) {
      return (
        <div className={`flex ${cls} shrink-0 items-center justify-center text-foreground`}>
          <MjvLogo className="h-[11px] w-auto" />
        </div>
      );
    }
    return (
      <Avatar className={cls}>
        {/* no-referrer: o googleusercontent.com recusa (403) foto com Referer de outro site. */}
        <AvatarImage src={userImg} alt={userName} referrerPolicy="no-referrer" className="object-cover" />
        <AvatarFallback className={size === "sm" ? "text-xs" : avatarColorClass}>{avatarInitials}</AvatarFallback>
      </Avatar>
    );
  };

  // MJV admin sem foto: footer expandido vira só o logo circular (sem nome/email).
  // Mesmo trigger compacto do modo collapsed, com margem lateral pra
  // não encostar nas bordas do sidebar.
  const compactTrigger = collapsed || mostraMarcaMjv;

  const handleLogout = () => {
    logout();
    navigate("/login");
  };

  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
      <DropdownMenuTrigger asChild>
        {compactTrigger ? (
          <button
            className={`flex items-center justify-center size-9 my-1 rounded-md transition-colors hover:bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring ${
              mostraMarcaMjv && !collapsed ? "mr-auto" : "mx-auto"
            }`}
            aria-label={userName}
          >
            {renderIdentity("sm")}
          </button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="w-full h-auto justify-start px-2 py-1.5 rounded-xl group transition-colors data-[state=open]:bg-accent/10 focus-visible:ring-0 outline-none"
          >
            <AvatarItem
              size="sm"
              leading={renderIdentity("md")}
              title={userName}
              subtitle={userEmail}
              className="max-w-full"
            />
          </Button>
        )}
      </DropdownMenuTrigger>

      <DropdownMenuContent
        size="sm"
        className="w-fit min-w-[180px] mb-2 p-1.5 rounded-lg"
        align="start"
        side="top"
        {...(collapsed && { sideOffset: 8 })}
      >
        {/* User info header — visível só no modo collapsed (admin e non-admin) */}
        {collapsed && (
          <>
            <div className="px-2 py-2 mb-1">
              <AvatarItem
                leading={renderIdentity("md")}
                title={userName}
                subtitle={userEmail}
              />
            </div>
            <DropdownMenuSeparator className="my-1 bg-border/50" />
          </>
        )}

        {/* --- Account --- */}
        {podeAbrirConfiguracoes && (
          <>
            <DropdownMenuItem onClick={() => { setMenuOpen(false); navigate("/settings?tab=profile"); }}>
              <Settings />
              Configurações
            </DropdownMenuItem>

            <DropdownMenuSeparator className="my-1 bg-border/50" />
          </>
        )}

        {/* --- Preferences --- */}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Languages />
            Idioma
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent className="p-1.5 rounded-lg">
              {(['pt-BR', 'es', 'en'] as Language[]).map(lang => (
                <DropdownMenuItem key={lang} onClick={() => setLanguage(lang)}>
                  {getLanguageLabel(lang)}
                  {language === lang && <Check className="ml-auto text-primary" />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>

        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <SwatchBook />
            Tema
          </DropdownMenuSubTrigger>
          <DropdownMenuPortal>
            <DropdownMenuSubContent className="p-1.5 rounded-lg min-w-[140px]">
              <DropdownMenuItem onClick={() => isDarkMode && toggleTheme()}>
                <Sun />
                Claro
                {!isDarkMode && <Check className="ml-auto text-primary" />}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => !isDarkMode && toggleTheme()}>
                <Moon />
                Escuro
                {isDarkMode && <Check className="ml-auto text-primary" />}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuPortal>
        </DropdownMenuSub>

        <DropdownMenuSeparator className="my-1 bg-border/50" />

        {/* Logout */}
        <DropdownMenuItem onClick={handleLogout} variant="destructive">
          <LogOut />
          Logout
        </DropdownMenuItem>

      </DropdownMenuContent>
    </DropdownMenu>
  );
}
