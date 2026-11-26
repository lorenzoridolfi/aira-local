/**
 * LoginForm — formulário de login.
 * E-mail/senha: autentica via POST /auth/login no api-auth (→ customer-member).
 * Google SSO: usa o botão do Google Identity Services (<GoogleLogin>) que
 * entrega o ID token (credential); enviamos via POST /auth/google ao api-auth,
 * que verifica o ID token, provisiona o usuário e responde access_token +
 * cookies HttpOnly (refresh/CSRF). Não há mais popup/redirect nem refresh_token
 * no corpo da resposta.
 */
import { GoogleLogin } from "@react-oauth/google";
import { useGoogleReCaptcha } from "react-google-recaptcha-v3";
import { useState, useEffect, useCallback } from "react";
import { useNavigate, Link } from "react-router";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { Loader2, AlertCircle, Eye, EyeOff } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Card, CardContent } from "@aira/ui/components/card";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@aira/ui/components/form";
import { Input } from "@aira/ui/components/input";
import { FlintLogo } from "@aira/ui/components/flint-logo";
import { useAuth, appRoleFromToken } from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";
import { API_BASE } from "@/lib/env";
import { COPY } from "@/lib/ui/copy";
import mjvLogo from "@/assets/mjv-logo.svg";

interface LoginInput {
  email: string;
  password: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

const CAPTCHA_ACTION_LOCAL_LOGIN = "local_login";
const CAPTCHA_ACTION_GOOGLE_LOGIN = "google_login";

export function LoginForm() {
  const [isLoading, setIsLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const { setCurrentTenant } = useTenant();
  const { login, setTokens, user } = useAuth();
  const [pendingRedirect, setPendingRedirect] = useState<string | null>(null);
  const { executeRecaptcha } = useGoogleReCaptcha();

  const apiBase = API_BASE;
  const navigate = useNavigate();

  const form = useForm<LoginInput>({
    defaultValues: { email: "", password: "" },
    mode: "onBlur",
  });

  // Aguarda o Context propagar o `user` antes de navegar — evita o
  // AuthGuard ver user === null e devolver o usuário pra /login.
  useEffect(() => {
    if (pendingRedirect && user) {
      navigate(pendingRedirect);
      setPendingRedirect(null);
    }
  }, [pendingRedirect, user, navigate]);

  const getCaptchaToken = useCallback(
    async (action: string): Promise<string | null> => {
      if (!executeRecaptcha) return null;
      try {
        return await executeRecaptcha(action);
      } catch {
        return null;
      }
    },
    [executeRecaptcha],
  );

  const onSubmit = async (data: LoginInput) => {
    setIsLoading(true);
    try {
      const captchaToken = await getCaptchaToken(CAPTCHA_ACTION_LOCAL_LOGIN);
      if (!captchaToken) {
        toast.error("Verificação de segurança indisponível.", {
          description: "Recarregue a página e tente novamente.",
          icon: <AlertCircle className="h-4 w-4" />,
        });
        return;
      }

      const result = await login({ ...data, captchaToken });
      if (result.appRole === "mjv-admin") {
        // mjv-admin começa em modo gestão (sem tenant ativo), cai no Dashboard.
        setCurrentTenant(null);
        setPendingRedirect("/settings/dashboard");
      } else {
        setPendingRedirect("/");
      }
    } catch (err) {
      const isCaptchaError =
        err instanceof Error && /captcha|verifica/i.test(err.message);
      const isNetwork =
        err instanceof TypeError ||
        (err instanceof Error && /network|fetch|failed/i.test(err.message));

      if (isCaptchaError) {
        toast.error("Verificação de segurança falhou.", {
          description: "Tente novamente.",
          icon: <AlertCircle className="h-4 w-4" />,
        });
      } else {
        toast.error(isNetwork ? COPY.errors.network : "E-mail ou senha incorretos.", {
          description: isNetwork ? undefined : "Confira seus dados e tente de novo.",
          icon: <AlertCircle className="h-4 w-4" />,
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  /**
   * Toasts do fluxo Google. A distinção importa: contas MJV não têm senha local
   * (o campo de e-mail bloqueia `@mjv`), então mandar "use e-mail e senha" quando
   * o problema é do servidor deixa o usuário sem saída nenhuma.
   *   - `credential`: o backend recusou o ID token (401).
   *   - `unavailable`: o backend não conseguiu verificar (5xx) — retentar resolve.
   *   - `network`: a requisição nem chegou ao backend.
   */
  const googleError = (variant: "credential" | "unavailable" | "network" = "credential") => {
    if (variant === "unavailable") {
      toast.error("Serviço de autenticação indisponível.", {
        description: "Tente novamente em instantes.",
        icon: <AlertCircle className="h-4 w-4" />,
      });
      return;
    }

    if (variant === "network") {
      toast.error(COPY.errors.network, {
        icon: <AlertCircle className="h-4 w-4" />,
      });
      return;
    }

    toast.error("Autenticação com Google falhou.", {
      description: "Tente de novo ou use e-mail e senha.",
      icon: <AlertCircle className="h-4 w-4" />,
    });
  };

  // <GoogleLogin> entrega o ID token (JWT) em `credential`. Obtemos o token
  // reCAPTCHA antes de enviar ao backend; o api-auth verifica ambos e responde
  // access_token + cookies HttpOnly (aira_rt/aira_csrf).
  const handleGoogleCredential = async (credential: string) => {
    try {
      const captchaToken = await getCaptchaToken(CAPTCHA_ACTION_GOOGLE_LOGIN);
      if (!captchaToken) {
        googleError();
        return;
      }

      const res = await fetch(`${apiBase}/auth/google`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id_token: credential, captcha_token: captchaToken }),
      });
      // 5xx = o api-auth não conseguiu verificar o token (ex.: JWKS do Google
      // inalcançável → GOOGLE_VERIFICATION_UNAVAILABLE). Não é credencial ruim.
      if (!res.ok) {
        googleError(res.status >= 500 ? "unavailable" : "credential");
        return;
      }
      const data = (await res.json()) as {
        access_token: string;
        user?: Parameters<typeof setTokens>[1];
      };
      // O `user` do corpo traz avatar (foto do Google) e flags; sem ele, só
      // chegariam no próximo refresh.
      setTokens(data.access_token, data.user);
      if (appRoleFromToken(data.access_token) === "mjv-admin") {
        setCurrentTenant(null);
        setPendingRedirect("/settings/dashboard");
      } else {
        setPendingRedirect("/");
      }
    } catch (err) {
      // `fetch` só rejeita quando a requisição não completou (rede/CORS).
      googleError(err instanceof TypeError ? "network" : "credential");
    }
  };

  return (
    <div className="min-h-screen w-full flex-1 flex flex-col items-center justify-center bg-background p-4">
      <div className="mb-8">
        <FlintLogo variant="full" className="h-8" />
      </div>

      <Card variant="ghost" className="max-w-sm w-full shadow-none">
        <CardContent>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <FormField
                control={form.control}
                name="email"
                rules={{
                  required: "Informe um email válido",
                  pattern: { value: EMAIL_PATTERN, message: "Informe um email válido" },
                  validate: (v) =>
                    !v.toLowerCase().includes('@mjv') ||
                    'Usuários MJV devem usar "Continuar com Google"',
                }}
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Email</FormLabel>
                    <FormControl>
                      <Input
                        type="email"
                        placeholder="seu@email.com"
                        disabled={isLoading}
                        autoComplete="email"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="password"
                rules={{ required: "Informe a senha" }}
                render={({ field }) => (
                  <FormItem>
                    <div className="flex items-center justify-between">
                      <FormLabel>Senha</FormLabel>
                      <Link
                        to="/forgot-password"
                        className="text-[11px] leading-none text-muted-foreground hover:text-foreground transition-colors"
                      >
                        Esqueceu a senha?
                      </Link>
                    </div>
                    <FormControl>
                      <div className="relative">
                        <Input
                          type={showPassword ? "text" : "password"}
                          placeholder="Sua senha"
                          disabled={isLoading}
                          autoComplete="current-password"
                          {...field}
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                          disabled={isLoading}
                          aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                        >
                          {showPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <Button type="submit" className="w-full" disabled={isLoading}>
                {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Entrar
              </Button>

              <div className="relative flex items-center py-1">
                <div className="flex-1 border-t border-border" />
                <span className="px-3 text-xs text-muted-foreground">ou</span>
                <div className="flex-1 border-t border-border" />
              </div>

              <div className="flex justify-center">
                <GoogleLogin
                  onSuccess={(cr) => {
                    if (cr.credential) {
                      void handleGoogleCredential(cr.credential);
                    } else {
                      googleError();
                    }
                  }}
                  onError={() => googleError()}
                  text="continue_with"
                  width="320"
                />
              </div>

              <div className="flex items-center justify-center gap-1.5 pt-2 text-[11px] text-muted-foreground">
                <span>Powered by</span>
                <img src={mjvLogo} alt="MJV" className="h-[9.6px] w-auto opacity-80" />
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
