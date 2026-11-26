import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Input OTP",
    tags: ["form", "otp", "code", "verification", "pin"],
    description: "One-time password input with segmented slots and separator support",
    pattern: "function",
    exports: ["InputOTP", "InputOTPGroup", "InputOTPSlot", "InputOTPSeparator"],
    props: [
      { name: "maxLength", type: "number", description: "Total number of OTP characters" },
      { name: "value", type: "string", description: "Controlled OTP value" },
      { name: "onChange", type: "(value: string) => void", description: "Change callback" },
      { name: "pattern", type: "string", description: "Regex string limitando caracteres aceitos (ex: \"^[0-9]+$\")." },
      { name: "onComplete", type: "(value: string) => void", description: "Callback quando todos slots preenchidos." },
    ],
    accessibility: [
      "Suporta auto-fill de SMS via autoComplete='one-time-code' nativo.",
      "Backspace remove e move foco anterior; setas ←→ navegam slots.",
      "Paste detecta múltiplos chars e distribui automaticamente.",
      "Forneça aria-label='Verification code' no InputOTP.",
    ],
    dos: [
      "Use para 2FA, email/sms verification, login de banco.",
      "Defina pattern para limitar a numérico ou alfanumérico conforme contexto.",
      "Combine com onComplete para auto-submit ao preencher.",
    ],
    donts: [
      "Não use OTP para senhas longas (8+) — visual fica esticado.",
      "Não esconda o foco visual nos slots — OTP precisa de feedback constante.",
      "Não impeça paste — usuários colam código do email.",
    ],
};

export default meta;
