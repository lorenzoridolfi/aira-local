import { useEffect, useRef, useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@aira/ui/components/avatar";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Button } from "@aira/ui/components/button";
import { Loader2, Check, AlertCircle } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { useMutation } from "@/hooks/use-mutation";
import { useUserAvatar } from "@/hooks/use-user-avatar";
import { COPY } from "@/lib/ui/copy";
import { ChangePasswordModal } from "./ChangePasswordModal";

type SaveStatus = "idle" | "saving" | "saved" | "error";

export function ProfileForm() {
  const { user } = useAuth();

  const userName = user?.name || "";
  const userEmail = user?.email || "";
  const { userImg, avatarInitials } = useUserAvatar();

  const [name, setName] = useState(userName);
  const [cargo, setCargo] = useState("");
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);

  const isDirty = name !== userName || cargo !== "";
  const [saveStatus, setSaveStatus] = useState<SaveStatus>("idle");
  const savedTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    },
    [],
  );

  const save = useMutation({
    mutationFn: async (payload: { name: string; cargo: string }) => {
      // @mock — simula latência do backend. Trocar por chamada real futuramente.
      await new Promise((r) => setTimeout(r, 600));
      return payload;
    },
    successMessage: COPY.success.saved,
    errorMessage: COPY.errors.save,
    onSuccess: () => {
      setSaveStatus("saved");
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
      savedTimerRef.current = window.setTimeout(() => {
        setSaveStatus("idle");
        savedTimerRef.current = null;
      }, 1500);
    },
    onError: () => setSaveStatus("error"),
  });

  const handleSave = () => {
    setSaveStatus("saving");
    void save.mutate({ name, cargo });
  };

  return (
    <>
      <div className="flex flex-col gap-6">
        {/* Avatar + Alterar senha */}
        <div className="flex items-center gap-4">
          <div className="relative group">
            <Avatar className="size-16">
              {/* no-referrer: o googleusercontent.com recusa (403) foto com Referer de outro site. */}
              <AvatarImage src={userImg} alt={userName} referrerPolicy="no-referrer" className="object-cover" />
              <AvatarFallback className="text-lg bg-secondary text-secondary-foreground">{avatarInitials}</AvatarFallback>
            </Avatar>
            <button
              type="button"
              className="absolute inset-0 flex items-center justify-center rounded-full bg-foreground/50 text-background text-xs opacity-0 group-hover:opacity-100 transition-opacity"
              aria-label="Alterar avatar"
            >
              Alterar
            </button>
          </div>
          <div className="flex flex-col flex-1 min-w-0">
            <span className="text-sm font-medium truncate">{userName}</span>
            <span className="text-xs text-muted-foreground truncate">{userEmail}</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => setPasswordModalOpen(true)}>
            Alterar senha
          </Button>
        </div>

        {/* Fields — grid 2 colunas */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="settings-name" className="text-sm font-normal text-muted-foreground">
              Nome completo
            </Label>
            <Input
              id="settings-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="settings-cargo" className="text-sm font-normal text-muted-foreground">
              Cargo / Função
            </Label>
            <Input
              id="settings-cargo"
              value={cargo}
              onChange={(e) => setCargo(e.target.value)}
              placeholder="Ex: Product Designer"
            />
          </div>
        </div>

        {/* Save */}
        <div className="flex justify-end items-center gap-3">
          {saveStatus === "saving" && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
              <Loader2 className="size-3.5 animate-spin" />
              {COPY.loading.saving}
            </span>
          )}
          {saveStatus === "saved" && (
            <span className="flex items-center gap-1.5 text-xs text-success" aria-live="polite">
              <Check className="size-3.5" />
              Salvo
            </span>
          )}
          {saveStatus === "error" && (
            <span className="flex items-center gap-1.5 text-xs text-destructive" aria-live="polite">
              <AlertCircle className="size-3.5" />
              Erro ao salvar
            </span>
          )}
          <Button
            disabled={!isDirty || save.isPending}
            isLoading={save.isPending}
            onClick={handleSave}
            size="sm"
          >
            Salvar
          </Button>
        </div>
      </div>

      <ChangePasswordModal open={passwordModalOpen} onOpenChange={setPasswordModalOpen} />
    </>
  );
}
