import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LoginForm } from "./LoginForm";

// JWT fake (header.payload.signature) — só o payload é decodificado por
// appRoleFromToken. Inclui uma role nativa não-admin para cair no redirect "/".
function fakeJwt(payload: Record<string, unknown> = {}): string {
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const body = { realm_access: { roles: ["customer-member"] }, ...payload };
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(body)}.sig`;
}

// ─── mocks de dependências externas ─────────────────────────────────────────

// <GoogleLogin> real injeta o iframe do GIS — inviável em jsdom. Mockamos para
// um botão que dispara onSuccess com um credential (ID token) fixo, simulando
// o usuário concluindo o fluxo do Google.
const GOOGLE_CREDENTIAL = "google.id.token";
vi.mock("@react-oauth/google", () => ({
  GoogleLogin: ({ onSuccess }: { onSuccess: (cr: { credential?: string }) => void }) => (
    <button type="button" onClick={() => onSuccess({ credential: GOOGLE_CREDENTIAL })}>
      Continuar com Google
    </button>
  ),
}));

// react-google-recaptcha-v3 — inviável em jsdom (carrega script externo).
// Mockamos o hook para retornar um token fixo e rastreável.
const CAPTCHA_TOKEN = "captcha-test-token";
const executeRecaptchaMock = vi.fn().mockResolvedValue(CAPTCHA_TOKEN);

vi.mock("react-google-recaptcha-v3", () => ({
  useGoogleReCaptcha: () => ({ executeRecaptcha: executeRecaptchaMock }),
  GoogleReCaptchaProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const loginMock = vi.fn();
const setTokensMock = vi.fn();
const setCurrentTenantMock = vi.fn();

vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ setCurrentTenant: setCurrentTenantMock }),
}));

vi.mock("@/providers/AuthProvider", async () => {
  const actual = await vi.importActual<typeof import("@/providers/AuthProvider")>(
    "@/providers/AuthProvider",
  );
  return {
    ...actual,
    useAuth: () => ({
      login: loginMock,
      setTokens: setTokensMock,
      user: null,
    }),
  };
});

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

// ─── helpers ────────────────────────────────────────────────────────────────

function renderLoginForm() {
  return render(
    <MemoryRouter>
      <LoginForm />
    </MemoryRouter>,
  );
}

// ─── setup / teardown ───────────────────────────────────────────────────────

beforeEach(() => {
  loginMock.mockClear();
  setTokensMock.mockClear();
  setCurrentTenantMock.mockClear();
  executeRecaptchaMock.mockClear();
  executeRecaptchaMock.mockResolvedValue(CAPTCHA_TOKEN);
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ─── testes ─────────────────────────────────────────────────────────────────

describe("LoginForm — login Google via ID token", () => {
  it("envia o ID token e o captcha_token a POST /auth/google e chama setTokens", async () => {
    const accessToken = fakeJwt();
    const apiUser = {
      id: "u1",
      email: "a@b.com",
      name: "Ada",
      app_role: "customer-member",
      avatarUrl: "https://lh3.googleusercontent.com/a/foto",
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ access_token: accessToken, expires_in: 900, user: apiUser }),
    } as unknown as Response);
    globalThis.fetch = fetchMock;

    const user = userEvent.setup();
    renderLoginForm();

    await user.click(screen.getByRole("button", { name: /continuar com google/i }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toMatch(/\/auth\/google$/);
    expect(init).toMatchObject({ method: "POST", credentials: "include" });

    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    // ID token do Google deve estar presente.
    expect(body.id_token).toBe(GOOGLE_CREDENTIAL);
    // captcha_token deve ser enviado junto ao id_token.
    expect(body.captcha_token).toBe(CAPTCHA_TOKEN);

    // O `user` do corpo vai junto (avatar do Google, flags); o refresh vive em cookie.
    expect(setTokensMock).toHaveBeenCalledWith(accessToken, apiUser);
  });

  it("executa reCAPTCHA com a action 'google_login' antes do POST", async () => {
    const accessToken = fakeJwt();
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ access_token: accessToken }),
    } as unknown as Response);

    const user = userEvent.setup();
    renderLoginForm();

    await user.click(screen.getByRole("button", { name: /continuar com google/i }));

    await waitFor(() => expect(executeRecaptchaMock).toHaveBeenCalledOnce());
    expect(executeRecaptchaMock).toHaveBeenCalledWith("google_login");
  });

  it("exibe toast de erro quando o fetch retorna status não-ok", async () => {
    const { toast } = await import("sonner");
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: () => Promise.resolve({ message: "CAPTCHA_FAILED" }),
    } as unknown as Response);

    const user = userEvent.setup();
    renderLoginForm();

    await user.click(screen.getByRole("button", { name: /continuar com google/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  });

  // Contas MJV não têm senha local (o campo de e-mail bloqueia `@mjv`), então o
  // toast de credencial deixaria o usuário sem saída quando a falha é do servidor.
  it("exibe indisponibilidade, e não erro de credencial, quando responde 502", async () => {
    const { toast } = await import("sonner");
    vi.mocked(toast.error).mockClear();
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 502,
      json: () => Promise.resolve({ code: "GOOGLE_VERIFICATION_UNAVAILABLE" }),
    } as unknown as Response);

    const user = userEvent.setup();
    renderLoginForm();

    await user.click(screen.getByRole("button", { name: /continuar com google/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    const [titulo] = vi.mocked(toast.error).mock.calls[0] as [string];
    expect(titulo).toMatch(/indisponível/i);
    expect(titulo).not.toMatch(/senha/i);
  });

  it("mantém o erro de credencial quando responde 401", async () => {
    const { toast } = await import("sonner");
    vi.mocked(toast.error).mockClear();
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: () => Promise.resolve({ code: "INVALID_GOOGLE_TOKEN" }),
    } as unknown as Response);

    const user = userEvent.setup();
    renderLoginForm();

    await user.click(screen.getByRole("button", { name: /continuar com google/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    const [titulo] = vi.mocked(toast.error).mock.calls[0] as [string];
    expect(titulo).toMatch(/autenticação com google falhou/i);
  });

  it("não chama fetch quando executeRecaptcha retorna null (provider não pronto)", async () => {
    executeRecaptchaMock.mockResolvedValue(null);
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock;

    const { toast } = await import("sonner");
    const user = userEvent.setup();
    renderLoginForm();

    await user.click(screen.getByRole("button", { name: /continuar com google/i }));

    // Aguarda o toast de erro ser chamado (indica que o fluxo foi encerrado).
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("LoginForm — login local (e-mail/senha)", () => {
  it("passa captchaToken ao login() do AuthProvider", async () => {
    loginMock.mockResolvedValue({ appRole: "customer-member" });

    const user = userEvent.setup();
    renderLoginForm();

    // Preenche os campos para passar a validação do react-hook-form.
    await user.type(screen.getByPlaceholderText(/seu@email.com/i), "alice@customer.com");
    await user.type(screen.getByPlaceholderText(/sua senha/i), "s3cret");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    await waitFor(() => expect(loginMock).toHaveBeenCalledOnce());

    const [credentials] = loginMock.mock.calls[0] as [{ email: string; password: string; captchaToken: string }];
    expect(credentials.email).toBe("alice@customer.com");
    expect(credentials.password).toBe("s3cret");
    // captchaToken deve ser o token retornado pelo mock do reCAPTCHA.
    expect(credentials.captchaToken).toBe(CAPTCHA_TOKEN);
  });

  it("executa reCAPTCHA com a action 'local_login' antes do POST", async () => {
    loginMock.mockResolvedValue({ appRole: "customer-member" });

    const user = userEvent.setup();
    renderLoginForm();

    await user.type(screen.getByPlaceholderText(/seu@email.com/i), "alice@customer.com");
    await user.type(screen.getByPlaceholderText(/sua senha/i), "s3cret");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    await waitFor(() => expect(executeRecaptchaMock).toHaveBeenCalledOnce());
    expect(executeRecaptchaMock).toHaveBeenCalledWith("local_login");
  });

  it("exibe toast de erro de segurança quando captchaToken é null", async () => {
    executeRecaptchaMock.mockResolvedValue(null);
    const { toast } = await import("sonner");

    const user = userEvent.setup();
    renderLoginForm();

    await user.type(screen.getByPlaceholderText(/seu@email.com/i), "alice@customer.com");
    await user.type(screen.getByPlaceholderText(/sua senha/i), "s3cret");
    await user.click(screen.getByRole("button", { name: /^entrar$/i }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(loginMock).not.toHaveBeenCalled();
  });
});
