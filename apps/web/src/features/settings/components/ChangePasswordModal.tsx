import { useState } from "react";
import { useNavigate } from "react-router";
import { Eye, EyeOff } from "lucide-react";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@/components/shared/responsive-modal";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Button } from "@aira/ui/components/button";
import { validatePassword } from "@/lib/password-strength";
import { PasswordStrengthMeter } from "@/features/auth/components/PasswordStrengthMeter";
import { COPY } from "@/lib/ui/copy";

interface ChangePasswordModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

function PasswordInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="pr-9"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus-visible:text-foreground focus-visible:outline-none transition-colors"
        aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
      >
        {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export function ChangePasswordModal({ open, onOpenChange }: ChangePasswordModalProps) {
  const navigate = useNavigate();
  const [current, setCurrent] = useState("");
  const [newPass, setNewPass] = useState("");
  const [confirm, setConfirm] = useState("");

  const passwordResult = validatePassword(newPass);
  const matches = newPass === confirm && confirm.length > 0;
  const isValid = current.length > 0 && passwordResult.valid && matches;

  const reset = () => {
    setCurrent("");
    setNewPass("");
    setConfirm("");
  };

  const handleSubmit = () => {
    // TODO: integrar com POST /auth/change-password.
    reset();
    onOpenChange(false);
  };

  const handleOpenChange = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const handleForgot = () => {
    onOpenChange(false);
    reset();
    navigate("/forgot-password");
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent className="max-w-[440px]" mobileClassName="px-4">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Alterar senha</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Use uma senha com pelo menos 8 caracteres, 1 maiúscula e 1 número.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="modal-current-pass" className="text-sm font-normal text-muted-foreground">
                Senha atual
              </Label>
              <button
                type="button"
                onClick={handleForgot}
                className="text-xs text-primary hover:underline"
              >
                Esqueci minha senha
              </button>
            </div>
            <PasswordInput id="modal-current-pass" value={current} onChange={setCurrent} />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="modal-new-pass" className="text-sm font-normal text-muted-foreground">
              Nova senha
            </Label>
            <PasswordInput id="modal-new-pass" value={newPass} onChange={setNewPass} />
            <PasswordStrengthMeter value={newPass} />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="modal-confirm-pass" className="text-sm font-normal text-muted-foreground">
              Confirmar nova senha
            </Label>
            <PasswordInput id="modal-confirm-pass" value={confirm} onChange={setConfirm} />
            {confirm.length > 0 && !matches && (
              <span className="text-xs text-destructive">{COPY.errors.password.mismatch}</span>
            )}
          </div>
        </div>

        <ResponsiveDialogFooter>
          <Button variant="outline" size="sm" onClick={() => handleOpenChange(false)}>
            Cancelar
          </Button>
          <Button disabled={!isValid} onClick={handleSubmit} size="sm">
            Alterar senha
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
