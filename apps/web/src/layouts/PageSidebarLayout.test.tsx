import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  PageSidebarLayout,
  MobileSidebarTrigger,
  useSidebarCollapse,
} from './PageSidebarLayout';

const h = vi.hoisted(() => ({ isMobile: false }));
vi.mock('@aira/ui/components/use-mobile', () => ({ useIsMobile: () => h.isMobile }));

beforeEach(() => {
  h.isMobile = false;
});

/** Sonda: lê o value do SidebarCollapseContext e chama `toggle` do value lido. */
function CollapseProbe() {
  const { collapsed, collapsible, toggle } = useSidebarCollapse();
  return (
    <div>
      <span data-testid="collapsed">{String(collapsed)}</span>
      <span data-testid="collapsible">{String(collapsible)}</span>
      <button type="button" onClick={toggle}>
        toggle-do-context
      </button>
    </div>
  );
}

describe('PageSidebarLayout — SidebarCollapseContext', () => {
  it('toggle do context alterna colapso em chamadas sucessivas (uncontrolled)', async () => {
    const user = userEvent.setup();
    render(
      <PageSidebarLayout sidebar={<CollapseProbe />} collapsible>
        <p>main</p>
      </PageSidebarLayout>,
    );

    expect(screen.getByTestId('collapsible')).toHaveTextContent('true');
    expect(screen.getByTestId('collapsed')).toHaveTextContent('false');

    await user.click(screen.getByRole('button', { name: 'toggle-do-context' }));
    expect(screen.getByTestId('collapsed')).toHaveTextContent('true');

    // 2º toggle: se `toggle` fechar sobre estado velho, não volta pra false.
    await user.click(screen.getByRole('button', { name: 'toggle-do-context' }));
    expect(screen.getByTestId('collapsed')).toHaveTextContent('false');
  });

  it('modo controlado só notifica o caller (não muda estado interno)', async () => {
    const user = userEvent.setup();
    const onCollapsedChange = vi.fn();
    render(
      <PageSidebarLayout
        sidebar={<CollapseProbe />}
        collapsible
        collapsed={false}
        onCollapsedChange={onCollapsedChange}
      >
        <p>main</p>
      </PageSidebarLayout>,
    );

    await user.click(screen.getByRole('button', { name: 'toggle-do-context' }));
    expect(onCollapsedChange).toHaveBeenCalledWith(true);
    // Controlado: sem novo prop `collapsed`, o valor exposto não muda.
    expect(screen.getByTestId('collapsed')).toHaveTextContent('false');

    await user.click(screen.getByRole('button', { name: 'toggle-do-context' }));
    expect(onCollapsedChange).toHaveBeenLastCalledWith(true);
  });

  /* A ÂNCORA do chevron nunca muda de lado — é sempre `right`, e o `top-8` o
     mantém na linha do rótulo do grupo. Trocar `right` por `left` no meio da
     transição faria o botão atravessar a tela: propriedades diferentes não
     interpolam. O que muda (e interpola) é o RECUO. */
  it('sem rail, o chevron fica colado na borda nos dois estados', () => {
    const naBorda = (collapsed: boolean) => (
      <PageSidebarLayout sidebar={<p>sidebar</p>} collapsible collapsed={collapsed}>
        <p>main</p>
      </PageSidebarLayout>
    );
    const { rerender } = render(naBorda(true));
    const fechado = screen.getByRole('button', { name: 'Expandir painel' });
    expect(fechado).toHaveClass('right-1');
    expect(fechado).toHaveClass('top-8');

    rerender(naBorda(false));
    expect(screen.getByRole('button', { name: 'Recolher painel' })).toHaveClass('right-1');
  });

  /* Com rail de ícones, fechado o chevron RECUA até o eixo deles: 20px de
     recuo num rail de 64px põem o centro dele nos 32px do centro dos ícones.
     Aberto ele volta a colar na borda, como no desenho. */
  it('com rail, o chevron recua até o eixo dos ícones ao fechar', () => {
    const comRail = (collapsed: boolean) => (
      <PageSidebarLayout sidebar={<p>sidebar</p>} collapsible collapsed={collapsed} collapsesToRail>
        <p>main</p>
      </PageSidebarLayout>
    );
    const { rerender } = render(comRail(true));
    const fechado = screen.getByRole('button', { name: 'Expandir painel' });
    // 64 (rail) − 20 (right-5) − 24 (size-6) = 20px → centro em 32px.
    expect(fechado).toHaveClass('right-5');
    // O recuo interpola porque continua sendo a MESMA propriedade.
    expect(fechado.className).toContain('right_500ms');
    expect(fechado).not.toHaveClass('left-5');

    rerender(comRail(false));
    expect(screen.getByRole('button', { name: 'Recolher painel' })).toHaveClass('right-1');
  });

  it('nunca colapsa em mobile', () => {
    h.isMobile = true;
    // Em mobile a sidebar só existe dentro do Sheet (fechado): a sonda vai no
    // main, que também está sob o SidebarCollapseContext.Provider.
    render(
      <PageSidebarLayout sidebar={<p>sidebar</p>} collapsible collapsed>
        <CollapseProbe />
      </PageSidebarLayout>,
    );
    expect(screen.getByTestId('collapsed')).toHaveTextContent('false');
  });
});

describe('PageSidebarLayout — MobileSidebarContext', () => {
  it('open() do context abre o Sheet em mobile', async () => {
    h.isMobile = true;
    const user = userEvent.setup();
    render(
      <PageSidebarLayout sidebar={<p>conteudo-da-sidebar</p>}>
        <MobileSidebarTrigger />
      </PageSidebarLayout>,
    );

    // Sheet fechado: a sidebar não está no documento.
    expect(screen.queryByText('conteudo-da-sidebar')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Abrir painel lateral' }));
    expect(await screen.findByText('conteudo-da-sidebar')).toBeInTheDocument();
  });

  it('trigger não renderiza em desktop nem com mobileSidebar="hidden"', () => {
    const { unmount } = render(
      <PageSidebarLayout sidebar={<p>sidebar</p>}>
        <MobileSidebarTrigger />
      </PageSidebarLayout>,
    );
    expect(
      screen.queryByRole('button', { name: 'Abrir painel lateral' }),
    ).not.toBeInTheDocument();
    unmount();

    h.isMobile = true;
    render(
      <PageSidebarLayout sidebar={<p>sidebar</p>} mobileSidebar="hidden">
        <MobileSidebarTrigger />
      </PageSidebarLayout>,
    );
    expect(
      screen.queryByRole('button', { name: 'Abrir painel lateral' }),
    ).not.toBeInTheDocument();
  });
});
