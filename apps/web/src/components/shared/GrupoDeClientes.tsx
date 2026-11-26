import type { ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '@aira/ui/components/avatar';
import { ListItem } from '@aira/ui/components/list-item';
import { cn } from '@/lib/utils';

export function tenantInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((p) => p[0] ?? '')
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/** Ação de cabeçalho de grupo (buscar, adicionar), só ícone. */
export function AcaoDoGrupo({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="flex size-5 items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-accent/10 hover:text-accent-foreground"
    >
      {children}
    </button>
  );
}

/** O rótulo de um grupo da coluna ("Clientes", "Por squad", "Por agente"): o mesmo
    traço miúdo em toda coluna que agrupa. */
export function RotuloDeGrupo({ children }: { children: ReactNode }) {
  return (
    <div className="mb-1 flex items-center justify-between px-2">
      <span className="text-[10px] font-medium tracking-wide text-muted-foreground/60">
        {children}
      </span>
    </div>
  );
}

/** Linha da lista de clientes: a mesma anatomia no Settings e na coluna do squad. */
export function LinhaDeLista({
  selected,
  leading,
  title,
  onClick,
}: {
  selected: boolean;
  leading: ReactNode;
  title: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={selected || undefined}
      className={cn(
        'rounded-md px-2 py-1 text-xs outline-none transition-colors',
        'hover:bg-accent/10 hover:text-accent-foreground',
        selected ? 'text-accent-foreground font-medium' : 'text-secondary-foreground',
      )}
    >
      <ListItem leading={leading} title={title} />
    </button>
  );
}

export interface ClienteDoGrupo {
  id: string;
  name: string;
  avatar_url?: string;
}

/**
 * O grupo "Clientes": rótulo com as ações à direita e uma linha por cliente, com o
 * avatar ou as iniciais. Nasceu no `SettingsAside` e mora aqui desde que a coluna do
 * squad aberto no Studio passou a ser a lista dos clientes que o usam: a mesma peça,
 * e não uma segunda lista desenhada à mão.
 */
function AvatarDoCliente({ cliente }: { cliente: ClienteDoGrupo }) {
  return (
    <Avatar className="size-4 shrink-0">
      {cliente.avatar_url && <AvatarImage src={cliente.avatar_url} alt={cliente.name} />}
      <AvatarFallback className="bg-muted-foreground/10 text-[8px] text-foreground">
        {tenantInitials(cliente.name)}
      </AvatarFallback>
    </Avatar>
  );
}

export function GrupoDeClientes({
  label = 'Clientes',
  clientes,
  selecionado,
  onSelect,
  acoes,
  vazio,
  antesDoRotulo,
  onRemover,
}: {
  label?: string;
  clientes: ClienteDoGrupo[];
  selecionado: string | null;
  /** Ausente = a linha não se clica e não acende: só a lixeira age nela (a coluna do
      squad aberto, 23/10). */
  onSelect?: (id: string) => void;
  /** As ações do cabeçalho (`AcaoDoGrupo`), à direita do rótulo. */
  acoes?: ReactNode;
  /** Sem clientes, a frase no lugar da lista. Ausente = só o cabeçalho. */
  vazio?: ReactNode;
  /** Acima do rótulo: as ações do grupo em largura cheia. O rótulo fica colado à
      lista, que é o que ele nomeia (23/10). */
  antesDoRotulo?: ReactNode;
  /** Presente = a lixeira no hover da linha tira o cliente do grupo. */
  onRemover?: (id: string) => void;
}) {
  return (
    <>
      {antesDoRotulo}
      <div className="mb-1 flex items-center justify-between px-2">
        <span className="text-[10px] font-medium tracking-wide text-muted-foreground/60">
          {label}
        </span>
        {acoes && <div className="flex items-center gap-0.5">{acoes}</div>}
      </div>
      {clientes.length === 0 && vazio}
      <div className="flex flex-col gap-1">
        {clientes.map((c) => (
          <div key={c.id} className="group/linha relative flex flex-col">
            {/* A lixeira é irmã da linha, não filha: botão dentro de botão não vale. */}
            {onSelect ? (
              <LinhaDeLista
                selected={selecionado === c.id}
                onClick={() => onSelect(c.id)}
                leading={<AvatarDoCliente cliente={c} />}
                title={c.name}
              />
            ) : (
              /* Sem clique, mas com o hover da linha (o da lixeira junto): ele mostra a
                 qual cliente a lixeira se refere. */
              <div className="rounded-md px-2 py-1 text-xs text-secondary-foreground transition-colors group-hover/linha:bg-accent/10 group-hover/linha:text-accent-foreground">
                <ListItem leading={<AvatarDoCliente cliente={c} />} title={c.name} />
              </div>
            )}
            {onRemover && (
              <button
                type="button"
                aria-label={`Desassociar ${c.name}`}
                onClick={() => onRemover(c.id)}
                className="absolute right-1 top-1/2 flex size-5 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:bg-accent/10 hover:text-destructive focus-visible:opacity-100 group-hover/linha:opacity-100"
              >
                <Trash2 className="size-3.5" />
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
}
