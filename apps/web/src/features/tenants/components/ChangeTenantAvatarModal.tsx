import { useState, useEffect } from 'react';
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogDescription,
} from '@/components/shared/responsive-modal';
import { Input } from '@aira/ui/components/input';
import { Button } from '@aira/ui/components/button';
import { Label } from '@aira/ui/components/label';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentAvatar?: string;
  onSave: (avatarUrl: string | undefined) => Promise<void> | void;
}

// Mock de troca de thumbnail: aceita URL pública. Quando integrar backend,
// trocar pelo upload de arquivo (input type="file" + endpoint).
export function ChangeTenantAvatarModal({ open, onOpenChange, currentAvatar, onSave }: Props) {
  const [url, setUrl] = useState(currentAvatar ?? '');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) setUrl(currentAvatar ?? '');
  }, [open, currentAvatar]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onSave(url.trim() || undefined);
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async () => {
    setSubmitting(true);
    try {
      await onSave(undefined);
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ResponsiveDialog open={open} onOpenChange={onOpenChange}>
      <ResponsiveDialogContent className="sm:max-w-[440px]">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>Thumbnail</ResponsiveDialogTitle>
        </ResponsiveDialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4 px-4 pb-4 sm:px-0 sm:pb-0">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tenant-avatar-url">URL da imagem</Label>
            <Input
              id="tenant-avatar-url"
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://..."
              autoFocus
            />
          </div>
          <div className="flex justify-between gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              onClick={handleRemove}
              disabled={submitting || !currentAvatar}
            >
              Remover
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={submitting}>
                Cancelar
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Salvando...' : 'Salvar'}
              </Button>
            </div>
          </div>
        </form>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
