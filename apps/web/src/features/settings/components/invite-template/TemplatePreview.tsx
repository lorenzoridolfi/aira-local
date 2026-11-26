import { ArrowRight, Copy } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@aira/ui/components/button';
import { FlintLogo } from '@aira/ui/components/flint-logo';
import type { InviteProfile, InviteTemplate } from '@/types/invite-template';
import { renderWithSample, SAMPLE_DATA } from '@/features/admin/lib/template-defaults';

interface TemplatePreviewProps {
  template: InviteTemplate;
  profile: InviteProfile;
}

/**
 * Preview HTML do email de convite. NÃO é o email real — é a representação
 * visual de como o template será renderizado depois que o backend interpolar
 * variáveis.
 *
 * Slots:
 * - greeting / body / cta_label: campos editáveis (interpolam {{nome_admin}}
 *   e {{nome_cliente}})
 * - {{senha_temp}}: ticket dashed (slot fixo)
 * - {{link_acesso}}: href do CTA (slot fixo)
 *
 * Aesthetic: editorial AI · DM Sans em escala display, brand pink em
 * topbar e glyph (logo full do DS), credencial como ticket dashed mono.
 *
 * MVP: variante SSO MJV (sem ticket de senha + Google glyph) está fora do
 * escopo atual; será retomada quando mjv-admin/mjv-member ganharem convite
 * próprio. Ver D:\Git\.tasks\roles-padronizacao-aira.md §2.4.
 */
export function TemplatePreview({ template, profile }: TemplatePreviewProps) {
  const greeting = template[`greeting_${profile}`];
  const title = template[`title_${profile}`];
  const body = template[`body_${profile}`];
  const ctaLabel = template[`cta_label_${profile}`];

  const handleCopyPassword = async () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(SAMPLE_DATA.senha_temp);
      toast.success('Senha copiada');
    }
  };

  return (
    <div className="rounded-xl bg-[#F4F1EC] p-4">
      {/* Card do email — dimensões padrão de email mkt (~520px) */}
      <div className="max-w-[520px] mx-auto bg-white rounded-md shadow-[0_8px_28px_rgba(15,15,15,0.08)] overflow-hidden">
        {/* Hero com gradient como background — saudação → título → logo
            sobrepostos à imagem do gradiente */}
        <div
          className="px-10 py-5 flex flex-col items-center justify-center gap-0"
          style={{
            backgroundImage: 'url(/assets/welcome-header.jpg)',
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            backgroundRepeat: 'no-repeat',
            minHeight: 240,
          }}
        >
          <span className="font-dm-sans text-sm text-[#6B6B6B]" style={{ marginBottom: 0 }}>
            {renderWithSample(greeting)}
          </span>
          <h1
            className="font-dm-sans text-[32px] leading-[1.05] font-semibold tracking-tight text-[#0F0F0F] text-center"
            style={{ marginBottom: 24 }}
          >
            {renderWithSample(title)}
          </h1>
          <FlintLogo variant="full" className="text-[#0F0F0F]" style={{ height: 45, width: 'auto' }} />
        </div>

        {/* Body */}
        <div className="px-10 pt-2 pb-10 flex flex-col items-center gap-6 text-center" style={{ maxWidth: 480, marginLeft: 'auto', marginRight: 'auto' }}>
          <p className="font-dm-sans text-sm text-[#3A3A3A] whitespace-pre-line" style={{ lineHeight: 1.6 }}>
            {renderWithSample(body)}
          </p>

          {/* Credencial — ticket dashed centralizado com a senha temp. */}
          <div className="relative border border-dashed border-[#0F0F0F]/40 rounded-md px-10 py-3.5 bg-[#FAFAF7] w-full">
            <p className="font-dm-sans text-[10px] text-[#6B6B6B] mb-1 text-center">
              Senha temporária · expira em 7d
            </p>
            <p className="font-mono text-sm font-medium text-[#0F0F0F] tabular-nums tracking-wide truncate text-center">
              {SAMPLE_DATA.senha_temp}
            </p>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={handleCopyPassword}
              aria-label="Copiar senha temporária"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#6B6B6B] hover:text-[#0F0F0F]"
            >
              <Copy />
            </Button>
          </div>

          {/* CTA — Button do DS com asChild pra preservar o <a>.
              Preto preenchido com ArrowRight no hover. */}
          <Button
            asChild
            size="default"
            className="group relative px-8 font-dm-sans mt-1"
          >
            <a href={SAMPLE_DATA.link_acesso}>
              {renderWithSample(ctaLabel)}
              <ArrowRight className="absolute right-3 top-1/2 -translate-y-1/2 size-4 opacity-0 -translate-x-1 transition-all duration-200 group-hover:opacity-100 group-hover:translate-x-0" />
            </a>
          </Button>

          <p className="font-dm-sans text-xs text-[#6B6B6B] leading-relaxed pt-2">
            Se o botão não funcionar, copie este link no navegador:<br />
            <span className="font-mono text-[10px] text-[#3A3A3A] break-all">
              {SAMPLE_DATA.link_acesso}
            </span>
          </p>
        </div>

        {/* Footer */}
        <div className="border-t border-[#E8E8E5] px-10 py-5 bg-[#FAFAF7]/50">
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-dm-sans text-[10px] text-[#6B6B6B]">
              <span className="text-[#0F0F0F] font-medium">flint</span> · MJV Tecnologia
            </p>
            <p className="font-dm-sans text-[10px] text-[#6B6B6B]">
              {SAMPLE_DATA.nome_cliente}
            </p>
          </div>
          <p className="font-dm-sans text-[10px] text-[#6B6B6B]/80 mt-2 leading-relaxed">
            Você recebeu este e-mail porque foi convidado(a) a administrar um espaço. Se não reconhece, ignore esta mensagem.
          </p>
        </div>
      </div>
    </div>
  );
}
