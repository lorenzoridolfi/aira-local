/**
 * SendByEmailModal — modal único de "enviar por email" do produto.
 *
 * Usado pela tela de resultados da pesquisa (/quali/:id/research) e pelo
 * entregável do canvas (/canvas/:id/entregavel), com o MESMO visual nas duas —
 * não há variante de tamanho. Antes eram dois componentes distintos: o de
 * research e o TotemShareModal (fonte grande do totem, hoje descontinuada).
 * Ver .specs/features/unificar-modal-envio-email/spec.md.
 *
 * Nesta entrega o email ainda NÃO é enviado: o contato vira um lead
 * (`POST /app/leads`) amarrado à sessão que gerou o conteúdo.
 */
import { useState } from "react";
import { Loader2, Mail } from "lucide-react";
import { toast } from "sonner";
import { Input } from "@aira/ui/components/input";
import { Label } from "@aira/ui/components/label";
import { Button } from "@aira/ui/components/button";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
} from "@/components/shared/responsive-modal";
import { useAuth } from "@/providers/AuthProvider";
import { isEmail } from "@/lib/email";
import { criarLead, type LeadSourceType } from "@/lib/leads-api";

interface SendByEmailModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Id da entrevista quali ou da sessão de AI Squad que gerou o conteúdo. */
  sessionId: string;
  sourceType?: LeadSourceType;
  /** Sobrescreve o texto de apoio — as telas falam de objetos diferentes. */
  description?: string;
}

const DEFAULT_DESCRIPTION = "Informe seus dados para receber uma cópia por email.";

export function SendByEmailModal({
  open,
  onOpenChange,
  sessionId,
  sourceType,
  description = DEFAULT_DESCRIPTION,
}: SendByEmailModalProps) {
  const { accessToken } = useAuth();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  // Fechar zera o form: o próximo uso (outro visitante, no totem) começa limpo.
  const handleOpenChange = (next: boolean) => {
    if (sending) return;
    if (!next) {
      setName("");
      setEmail("");
      setError(null);
    }
    onOpenChange(next);
  };

  const submit = async () => {
    if (sending) return;
    // Validação no submit, com erro inline: um botão travado não diz ao usuário
    // o que está errado. `isEmail` é a checagem linear de @/lib/email — não
    // reintroduzir regex aqui (ReDoS, S5852).
    if (name.trim().length === 0) {
      setError("Digite seu nome.");
      return;
    }
    if (!isEmail(email)) {
      setError("Digite um email válido, como nome@empresa.com.");
      return;
    }
    setError(null);
    setSending(true);
    try {
      await criarLead(
        { name: name.trim(), email: email.trim(), sessionId, sourceType },
        accessToken,
      );
      setName("");
      setEmail("");
      onOpenChange(false);
      toast.success("Dados enviados", {
        description: "Em breve você recebe uma cópia por email.",
      });
    } catch {
      // Nada do erro do backend chega à tela — só a mensagem genérica.
      toast.error("Não foi possível enviar. Tente novamente.");
    } finally {
      setSending(false);
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={handleOpenChange}>
      <ResponsiveDialogContent className="max-w-[400px]">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Enviar por email</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>{description}</ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className="flex flex-col gap-4 px-6 py-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="send-email-name">Nome</Label>
            <Input
              id="send-email-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Seu nome"
              disabled={sending}
              aria-invalid={error ? true : undefined}
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="send-email-email">Email</Label>
            <Input
              id="send-email-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submit();
              }}
              placeholder="nome@empresa.com"
              disabled={sending}
              aria-invalid={error ? true : undefined}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
        <ResponsiveDialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={sending}>
            Cancelar
          </Button>
          <Button onClick={() => void submit()} disabled={sending}>
            {sending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Enviando…
              </>
            ) : (
              <>
                <Mail className="h-4 w-4" />
                Enviar
              </>
            )}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
