import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { Activity } from 'lucide-react';
import { TransactionTable } from './economy/transaction-table';
import { ErrorBoundary } from './common/error-boundary';
import { MetricCard } from './dashboard/metric-card';
import { DemoModeBanner } from './common/demo-mode-banner';
import { useAuthStore } from '@/stores/auth-store';
import { Transaction } from '@/types/telemetry';

class TriggeredErrorBoundary extends ErrorBoundary {
  state = {
    hasError: true,
    errorMessage: 'Erro crítico de telemetria',
  };
}

describe('UI component static rendering', () => {
  afterEach(() => {
    useAuthStore.setState({
      token: null,
      user: null,
      isAuthenticated: false,
      isDemoMode: false,
    });
  });

  it('renders TransactionTable empty state and populated rows', () => {
    const emptyHtml = renderToStaticMarkup(<TransactionTable transactions={[]} />);
    assert.match(emptyHtml, /Nenhuma movimentação financeira registrada neste filtro\./);

    const transactions: Transaction[] = [
      {
        id: 1,
        type: 'EARN',
        amount: 45000,
        balance: 200000,
        source: 'mta_racing',
        description: 'Prêmio bateria noturna',
        timestamp: '2026-06-15T20:00:00.000Z',
        player: { lastUsername: 'Gabriel_Feijo' },
      },
      {
        id: 2,
        type: 'SPEND',
        amount: 12000,
        balance: 188000,
        source: 'spc_carshop',
        description: 'Peças de performance',
        timestamp: '2026-06-15T20:15:00.000Z',
        player: { lastUsername: 'Lucas_Drift' },
      },
    ];

    const populatedHtml = renderToStaticMarkup(
      <TransactionTable transactions={transactions} showDate={false} />,
    );
    assert.match(populatedHtml, /Gabriel_Feijo/);
    assert.match(populatedHtml, /Lucas_Drift/);
    assert.match(populatedHtml, /mta_racing/);
    assert.match(populatedHtml, /Prêmio bateria noturna/);
    assert.match(populatedHtml, /\+.*45\.000/);
    assert.match(populatedHtml, /-.*12\.000/);
  });

  it('renders ErrorBoundary children and fallback error state', () => {
    const normalHtml = renderToStaticMarkup(
      <ErrorBoundary>
        <span>Telemetria Ativa</span>
      </ErrorBoundary>,
    );
    assert.match(normalHtml, /Telemetria Ativa/);

    const derived = ErrorBoundary.getDerivedStateFromError(new Error('Falha de renderização'));
    assert.deepEqual(derived, {
      hasError: true,
      errorMessage: 'Falha de renderização',
    });

    const fallbackHtml = renderToStaticMarkup(
      <TriggeredErrorBoundary>
        <span>Oculto</span>
      </TriggeredErrorBoundary>,
    );
    assert.match(fallbackHtml, /Falha na Interface de Telemetria/);
    assert.match(fallbackHtml, /Erro crítico de telemetria/);
    assert.match(fallbackHtml, /Recarregar Painel/);
  });

  it('renders MetricCard with label, value, and footers', () => {
    const html = renderToStaticMarkup(
      <MetricCard
        label="PILOTOS ATIVOS"
        value="34"
        icon={Activity}
        footerLeft="Capacidade: 128"
        footerRight="Online"
      />,
    );
    assert.match(html, /PILOTOS ATIVOS/);
    assert.match(html, /34/);
    assert.match(html, /Capacidade: 128/);
    assert.match(html, /Online/);
    assert.match(html, /<svg/);
  });

  it('renders DemoModeBanner only when isDemoMode is true', () => {
    useAuthStore.setState({ isDemoMode: false });
    const hiddenHtml = renderToStaticMarkup(<DemoModeBanner />);
    assert.equal(hiddenHtml, '');

    useAuthStore.setState({ isDemoMode: true });
    const visibleHtml = renderToStaticMarkup(<DemoModeBanner />);
    assert.match(visibleHtml, /Modo Snapshot Local/);
    assert.match(visibleHtml, /Sair do Snapshot/);
  });
});
