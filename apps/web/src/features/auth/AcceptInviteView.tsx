import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@aira/ui/components/button';
import { Input } from '@aira/ui/components/input';
import { Label } from '@aira/ui/components/label';
import { Card, CardContent } from '@aira/ui/components/card';
import { Heading } from '@aira/ui/components/heading';
import { FlintLogo } from '@aira/ui/components/flint-logo';
import { apiFetch, ApiError } from '@/lib/api';
import { useMutation } from '@/hooks/use-mutation';
import { COPY } from '@/lib/ui/copy';
import { validatePassword } from '@/lib/password-strength';
import { PasswordStrengthMeter } from './components/PasswordStrengthMeter';
import mjvLogo from '@/assets/mjv-logo.svg';

/** O que a rota pública devolve antes do formulário. Sem token, sem id. */
interface InvitationPreview {
  email: string;
  organizationName: string;
  role: string;
}

type ViewState = 'carregando' | 'formulario' | 'invalido' | 'sem_assento' | 'indisponivel';

const ROLE_LABEL: Record<string, string> = {
  'customer-admin': 'admin',
  'customer-member': 'user',
};

/**
 * Traduz a falha em estado de tela.
 *
 * 410 é o ÚNICO que vira "convite inválido": o backend responde o mesmo 410 para
 * token inexistente, expirado, revogado e já consumido, de propósito — quem
 * ainda não integra a organização não deve conseguir distinguir os quatro. 409 é
 * distinguível por decisão explícita (D11): o convite é legítimo e a pessoa não
 * errou nada; a organização ficou sem licença entre o convite e o aceite.
 *
 * ⚠️ Qualquer outra coisa (rede fora, 502, 500) NÃO pode virar "convite
 * inválido": mandaria a pessoa pedir um convite novo para resolver um problema
 * que é nosso, e o convite que ela tem continua bom.
 */
function estadoDoErro(err: unknown): ViewState {
  if (err instanceof ApiError && err.status === 410) return 'invalido';
  if (err instanceof ApiError && err.status === 409) return 'sem_assento';
  return 'indisponivel';
}

/** Mensagem de negócio do api-app (`{ code, message }`), ou o fallback. */
function mensagemDoBackend(err: unknown, fallback: string): string {
  if (!(err instanceof ApiError)) return fallback;
  try {
    const corpo = JSON.parse(err.message) as { message?: string };
    return corpo?.message ?? fallback;
  } catch {
    return fallback;
  }
}

/**
 * Tela pública de aceite de convite (`/convite/:token`).
 *
 * Fora do `AuthGuard`: quem abre este link ainda não tem conta. O token é a
 * única credencial, e a autorização acontece no backend, por igualdade de hash.
 *
 * ⚠️ **O token não vai para lugar nenhum além do corpo/URL da requisição.** Sem
 * log, sem telemetria, sem `document.title` — o título da aba entra no
 * histórico do navegador e em captura de tela de suporte.
 *
 * ⚠️ Não usa `useFetch`: aquele hook **retorna cedo quando não há
 * `accessToken`** (`use-fetch.ts:50`), o que é correto para o app autenticado e
 * deixaria esta tela em carregamento eterno. Daí o efeito manual com `apiFetch`,
 * que já monta base URL e trata o `Authorization` ausente sem nada a adaptar.
 *
 * **Sem autologin** (D10): no sucesso, vai para o login. Emitir sessão aqui
 * duplicaria a parte mais delicada da auth numa rota pública para economizar uma
 * tela.
 */
export function AcceptInviteView() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();

  const [state, setState] = useState<ViewState>('carregando');
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [nome, setNome] = useState('');
  const [senha, setSenha] = useState('');
  const [confirmacao, setConfirmacao] = useState('');

  useEffect(() => {
    if (!token) {
      setState('invalido');
      return;
    }
    let ativo = true;
    apiFetch<InvitationPreview>(`/app/invitations/${encodeURIComponent(token)}`)
      .then((res) => {
        if (!ativo) return;
        setPreview(res);
        setState('formulario');
      })
      .catch((err: unknown) => {
        if (!ativo) return;
        setState(estadoDoErro(err));
      });
    return () => {
      ativo = false;
    };
  }, [token]);

  const aceite = useMutation({
    mutationFn: async () => {
      const resultado = validatePassword(senha);
      if (!resultado.valid) throw new Error(COPY.errors.password.tooShort);
      if (senha !== confirmacao) throw new Error(COPY.errors.password.mismatch);
      if (!nome.trim()) throw new Error('Informe o seu nome.');

      try {
        await apiFetch(`/app/invitations/${encodeURIComponent(token ?? '')}/accept`, {
          method: 'POST',
          body: JSON.stringify({ name: nome.trim(), password: senha }),
        });
      } catch (err) {
        // 409 e 410 trocam a tela inteira: não são erro de preenchimento, e
        // repetir o formulário deixaria a pessoa tentando de novo contra uma
        // parede. Os demais viram toast e o formulário continua de pé.
        const proximo = estadoDoErro(err);
        if (proximo !== 'indisponivel') {
          setState(proximo);
          throw new Error('');
        }
        throw new Error(mensagemDoBackend(err, COPY.errors.generic));
      }
    },
    successMessage: 'Acesso ativado. Entre com o seu e-mail e a nova senha.',
    errorMessage: (err) => (err instanceof Error && err.message ? err.message : ''),
    onSuccess: () => navigate('/login'),
  });

  const senhaResultado = validatePassword(senha);
  const senhasConferem = senha.length > 0 && senha === confirmacao;
  const podeEnviar =
    nome.trim().length > 0 && senhaResultado.valid && senhasConferem && !aceite.isPending;

  return (
    <div className="min-h-screen w-full flex-1 flex flex-col items-center justify-center bg-background p-4">
      <div className="mb-8">
        <FlintLogo variant="full" className="h-8" />
      </div>

      <Card variant="ghost" className="max-w-sm w-full shadow-none">
        <CardContent className="flex flex-col gap-4">
          {state === 'carregando' && (
            <div
              className="flex flex-col items-center gap-3 py-6"
              aria-busy="true"
              aria-label="Validando convite"
            >
              <div className="size-6 animate-spin rounded-full border-2 border-muted-foreground border-t-transparent" />
              <p className="text-xs text-muted-foreground">Validando o convite…</p>
            </div>
          )}

          {state === 'formulario' && preview && (
            <>
              <div className="flex flex-col gap-1">
                <Heading variant="h5" as="h1">
                  Ativar seu acesso
                </Heading>
                <p className="text-xs text-muted-foreground">
                  Você foi convidado para a <strong>{preview.organizationName}</strong> como{' '}
                  {ROLE_LABEL[preview.role] ?? preview.role}. Escolha seu nome e uma senha para
                  entrar.
                </p>
              </div>

              <div className="rounded-md border border-border bg-muted/40 px-3 py-2">
                {/* Só leitura: o e-mail é o do convite e mudá-lo aqui daria a
                    quem tem o link o poder de criar conta para outro endereço. */}
                <p className="text-xs text-muted-foreground">E-mail</p>
                <p className="text-sm text-foreground">{preview.email}</p>
              </div>

              <form
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  void aceite.mutate();
                }}
              >
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="accept-name">Seu nome</Label>
                  <Input
                    id="accept-name"
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    placeholder="Como você quer ser chamado"
                    disabled={aceite.isPending}
                    autoComplete="name"
                    autoFocus
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="accept-password">Senha</Label>
                  <Input
                    id="accept-password"
                    type="password"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    disabled={aceite.isPending}
                    autoComplete="new-password"
                  />
                  <PasswordStrengthMeter value={senha} />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="accept-password-confirm">Confirmar senha</Label>
                  <Input
                    id="accept-password-confirm"
                    type="password"
                    value={confirmacao}
                    onChange={(e) => setConfirmacao(e.target.value)}
                    disabled={aceite.isPending}
                    autoComplete="new-password"
                  />
                  {confirmacao.length > 0 && !senhasConferem && (
                    <span className="text-[11px] text-destructive">
                      {COPY.errors.password.mismatch}
                    </span>
                  )}
                </div>

                <Button
                  type="submit"
                  disabled={!podeEnviar}
                  isLoading={aceite.isPending}
                  className="w-full"
                >
                  Ativar acesso
                </Button>
              </form>
            </>
          )}

          {state === 'invalido' && (
            <>
              <div className="flex flex-col gap-1">
                <Heading variant="h5" as="h1">
                  Este convite não é mais válido
                </Heading>
                {/* Mesma mensagem para as quatro causas (inexistente, expirado,
                    revogado, já usado): saber em qual delas caiu é informação
                    sobre uma organização que a pessoa ainda não integra. Em
                    troca, o texto é ACIONÁVEL — diz o que fazer, não o que houve. */}
                <p className="text-xs text-muted-foreground">
                  Peça um novo convite a quem administra a sua organização. Convites valem por 7
                  dias e cada link funciona uma única vez.
                </p>
              </div>
            </>
          )}

          {state === 'sem_assento' && (
            <>
              <div className="flex flex-col gap-1">
                <Heading variant="h5" as="h1">
                  A organização está sem licenças
                </Heading>
                {/* D11 — distinguível de propósito: o convite é legítimo e a
                    pessoa não fez nada errado. Esconder isso a deixaria tentando
                    de novo contra uma parede que só outra pessoa pode derrubar. */}
                <p className="text-xs text-muted-foreground">
                  Seu convite continua bom, mas todas as licenças da organização estão ocupadas
                  neste momento. Fale com quem administra a sua organização para liberar uma e
                  abra este link de novo.
                </p>
              </div>
            </>
          )}

          {state === 'indisponivel' && (
            <>
              <div className="flex flex-col gap-1">
                <Heading variant="h5" as="h1">
                  Não foi possível validar o convite
                </Heading>
                {/* ⚠️ Deliberadamente NÃO diz "convite inválido": a falha é
                    nossa, o convite continua bom, e mandar pedir outro faria a
                    pessoa queimar o link que funciona. */}
                <p className="text-xs text-muted-foreground">
                  O problema é do nosso lado. Verifique sua conexão e tente de novo em instantes —
                  seu convite continua válido.
                </p>
              </div>
              <Button onClick={() => window.location.reload()} className="w-full">
                Tentar de novo
              </Button>
            </>
          )}

          <Link
            to="/login"
            className="text-[11px] text-muted-foreground hover:text-foreground transition-colors self-center"
          >
            Já tem acesso? Entrar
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
