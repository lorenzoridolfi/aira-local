import { useState } from 'react';
import { toast } from 'sonner';
import { useInviteTemplate } from '@/features/admin/hooks/use-invite-template';
import { DEFAULT_TEMPLATE } from '@/features/admin/lib/template-defaults';
import type { InviteProfile, InviteTemplate } from '@/types/invite-template';
import { TemplateEditor } from './TemplateEditor';
import { TemplatePreview } from './TemplatePreview';

function isEqualTemplate(a: InviteTemplate, b: InviteTemplate): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

interface InviteTemplateEditorProps {
  /** Role atual controlada pelo SettingsView (role tabs vivem lá). */
  profile: InviteProfile;
}

export function InviteTemplateEditor({ profile }: InviteTemplateEditorProps) {
  const { template, save, reset } = useInviteTemplate();
  // Draft local; só vai pro localStorage no clique de Salvar (sem auto-save).
  const [draft, setDraft] = useState<InviteTemplate>(template);

  const isDirty = !isEqualTemplate(draft, template);
  const overridden = !isEqualTemplate(template, DEFAULT_TEMPLATE);

  const handleSave = () => {
    save(draft);
    toast.success('Template salvo');
  };

  const handleReset = () => {
    reset();
    setDraft(DEFAULT_TEMPLATE);
    toast.success('Template restaurado ao padrão');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[45fr_55fr] gap-6">
      <div className="lg:pr-8">
        <TemplateEditor
          template={draft}
          profile={profile}
          onChange={setDraft}
          onReset={handleReset}
          onSave={handleSave}
          isDirty={isDirty}
          canReset={overridden}
        />
      </div>
      <TemplatePreview template={draft} profile={profile} />
    </div>
  );
}
