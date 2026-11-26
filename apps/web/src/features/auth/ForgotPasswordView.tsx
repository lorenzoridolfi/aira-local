import { useState, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

const apiBase = import.meta.env.VITE_API_URL ?? "http://localhost:3000";
import { Button } from "@aira/ui/components/button";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Card, CardContent } from "@aira/ui/components/card";
import { Heading } from "@aira/ui/components/heading";
import { FlintLogo } from "@aira/ui/components/flint-logo";
import { useMutation } from "@/hooks/use-mutation";
import { COPY } from "@/lib/ui/copy";
import { validatePassword } from "@/lib/password-strength";
import { PasswordStrengthMeter } from "./components/PasswordStrengthMeter";
import mjvLogo from "@/assets/mjv-logo.svg";

const EMAIL_PATTERN = /^[^@\s]+@[^@\s.]+(?:\.[^@\s.]+)+$/;

type ViewState =
  | "request"
  | "request_sent"
  | "reset"
  | "reset_expired"
  | "reset_used"
  | "reset_invalid"
  | "reset_done";

/** Traduz o código de erro do backend no slug que a tela de reset entende. */
function resolveResetErrorSlug(code: string | undefined): string {
  if (code === "TOKEN_EXPIRED") return "expired";
  if (code === "TOKEN_USED") return "used";
  return "invalid";
}

function resolveInitialState(token: string | null): ViewState {
  if (token === null || token === "") return "request";
  if (token === "expired") return "reset_expired";
  if (token === "used") return "reset_used";
  if (token === "invalid") return "reset_invalid";
  return "reset";
}

export function ForgotPasswordView() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const tokenParam = searchParams.get("token");
  const initialState = useMemo(() => resolveInitialState(tokenParam), [tokenParam]);

  const [state, setState] = useState<ViewState>(initialState);
  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const requestMutation = useMutation({
    mutationFn: async (value: string) => {
      if (!EMAIL_PATTERN.test(value)) {
        throw new Error(COPY.errors.emailInvalid);
      }
      const res = await fetch(`${apiBase}/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: value }),
      });
      if (!res.ok) throw new Error(COPY.errors.generic);
    },
    successMessage: COPY.success.passwordReset,
    errorMessage: (err) =>
      err instanceof Error ? err.message : COPY.errors.generic,
    onSuccess: () => setState("request_sent"),
  });

  const resetMutation = useMutation({
    mutationFn: async ({ password, confirm }: { password: string; confirm: string }) => {
      const result = validatePassword(password);
      if (!result.valid) {
        throw new Error(COPY.errors.password.tooShort);
      }
      if (password !== confirm) {
        throw new Error(COPY.errors.password.mismatch);
      }
      const res = await fetch(`${apiBase}/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenParam, password }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { code?: string };
        const slug = resolveResetErrorSlug(body.code);
        navigate(`/forgot-password?token=${slug}`);
        throw new Error();
      }
    },
    successMessage: COPY.success.passwordChanged,
    errorMessage: (err) =>
      err instanceof Error && err.message ? err.message : "",
    onSuccess: () => setState("reset_done"),
  });

  const passwordResult = validatePassword(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;
  const canSubmitReset = passwordResult.valid && passwordsMatch && !resetMutation.isPending;

  return (
    <div className="min-h-screen w-full flex-1 flex flex-col items-center justify-center bg-background p-4">
      <div className="mb-8">
        <FlintLogo variant="full" className="h-8" />
      </div>

      <Card variant="ghost" className="max-w-sm w-full shadow-none">
        <CardContent className="flex flex-col gap-4">
          {state === "request" && (
            <>
              <div className="flex flex-col gap-1">
                <Heading variant="h5" as="h1">Recuperar acesso</Heading>
                <p className="text-xs text-muted-foreground">
                  Informe o e-mail cadastrado e enviaremos um link para redefinir a senha.
                </p>
              </div>
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  void requestMutation.mutate(email);
                }}
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="email">E-mail</Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nome@empresa.com"
                    disabled={requestMutation.isPending}
                    autoComplete="email"
                    autoFocus
                  />
                </div>
                <Button
                  type="submit"
                  disabled={!email || requestMutation.isPending}
                  isLoading={requestMutation.isPending}
                  className="w-full"
                >
                  Enviar link de recuperação
                </Button>
              </form>
            </>
          )}

          {state === "request_sent" && (
            <>
              <div className="flex flex-col gap-1">
                <Heading variant="h5" as="h1">Recuperar acesso</Heading>
              </div>
              <div className="rounded-md border border-border bg-muted/40 p-3">
                <p className="text-xs text-foreground">
                  Se houver uma conta para esse e-mail, você receberá um link em
                  instantes. Confira também a caixa de spam.
                </p>
              </div>
            </>
          )}

          {state === "reset" && (
            <>
              <div className="flex flex-col gap-1">
                <Heading variant="h5" as="h1">Definir nova senha</Heading>
                <p className="text-xs text-muted-foreground">
                  Escolha uma senha que você não usa em outros serviços.
                </p>
              </div>
              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void resetMutation.mutate({ password: newPassword, confirm: confirmPassword });
                }}
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="new-password">Nova senha</Label>
                  <Input
                    id="new-password"
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    disabled={resetMutation.isPending}
                    autoComplete="new-password"
                    autoFocus
                  />
                  <PasswordStrengthMeter value={newPassword} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="confirm-password">Confirmar nova senha</Label>
                  <Input
                    id="confirm-password"
                    type="password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    disabled={resetMutation.isPending}
                    autoComplete="new-password"
                  />
                  {confirmPassword.length > 0 && !passwordsMatch && (
                    <span className="text-[11px] text-destructive">
                      {COPY.errors.password.mismatch}
                    </span>
                  )}
                </div>
                <Button
                  type="submit"
                  disabled={!canSubmitReset}
                  isLoading={resetMutation.isPending}
                  className="w-full"
                >
                  Redefinir senha
                </Button>
              </form>
            </>
          )}

          {(state === "reset_expired" || state === "reset_used" || state === "reset_invalid") && (
            <>
              <div className="flex flex-col gap-1">
                <Heading variant="h5" as="h1">
                  {state === "reset_expired" && "Este link expirou"}
                  {state === "reset_used" && "Este link já foi usado"}
                  {state === "reset_invalid" && "Link inválido"}
                </Heading>
                <p className="text-xs text-muted-foreground">
                  {state === "reset_expired" &&
                    "Os links de redefinição valem por 30 minutos. Peça um novo para continuar."}
                  {state === "reset_used" &&
                    "Cada link funciona uma única vez. Se ainda precisar redefinir, peça um novo."}
                  {state === "reset_invalid" &&
                    "Não foi possível validar este link. Confira se você abriu o mais recente ou peça um novo."}
                </p>
              </div>
              <Button
                onClick={() => {
                  navigate("/forgot-password");
                  setState("request");
                }}
                className="w-full"
              >
                Pedir novo link
              </Button>
            </>
          )}

          {state === "reset_done" && (
            <>
              <div className="flex flex-col gap-1">
                <Heading variant="h5" as="h1">Senha redefinida</Heading>
                <p className="text-xs text-muted-foreground">
                  Pronto. Agora é só entrar com a nova senha.
                </p>
              </div>
              <Button onClick={() => navigate("/login")} className="w-full">
                Ir para o login
              </Button>
            </>
          )}

          <Link
            to="/login"
            className="text-[11px] text-muted-foreground hover:text-foreground transition-colors self-center"
          >
            Voltar ao login
          </Link>

          <div className="flex items-center justify-center gap-1.5 pt-2 text-[11px] text-muted-foreground">
            <span>Powered by</span>
            <img src={mjvLogo} alt="MJV" className="h-[9.6px] w-auto opacity-80" />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
