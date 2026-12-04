import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { trafficWindow, type TrafficReport } from '../lib/project-traffic';
import { TrafficOverview } from './TrafficOverview';

const totals = { views: 3, visitors: 1, visits: 2, bounceRate: 50, durationSeconds: 150 };
const report: TrafficReport = {
  current: totals, previous: totals, trend: [{ start: '2026-12-01T10:00:00Z', views: 3 }],
  pages: [{ path: '/cart', views: 3 }], referrers: [{ hostname: 'search.example', visits: 1 }],
  campaigns: [{ campaign: 'Spring%20sale', source: 'mail', medium: 'email', visits: 1 }],
};

function render(data: TrafficReport | null, range: string) {
  document.body.innerHTML = renderToStaticMarkup(<TrafficOverview report={data}
    overviewHref="/app/projects/shop?environment=staging" window={trafficWindow('free', range)} />);
}

it('shows observed metrics, retained ranges, previous values, and accessible trend and rankings', () => {
  render(report, '24h');
  expect(document.body.textContent).toContain('Avg. observed duration2m 30s');
  expect(document.body.textContent).toContain('Previous 24 hours');
  expect(document.querySelector('nav [aria-current="page"]')?.textContent).toBe('24 hours');
  expect(document.querySelector('nav a:last-child')?.getAttribute('href')).toBe('/app/projects/shop?environment=staging&trafficRange=7d');
  expect(document.querySelectorAll('nav a')).toHaveLength(2);
  expect(document.querySelector('figure details')?.textContent).toContain('10:00 UTC');
  const campaign = document.querySelector('table[aria-label="UTM campaigns"] tbody');
  expect(campaign?.textContent).toMatch(/Spring sale.*Source mail.*Medium email/);
  expect(campaign?.querySelector('td:last-child')?.textContent).toBe('1');
});

it('shows the direction of page-view changes and handles a zero comparison period', () => {
  render({ ...report, previous: { ...totals, views: 2 } }, '24h');
  expect(document.body.textContent).toContain('+50%');
  render({ ...report, previous: { ...totals, views: 4 } }, '24h');
  expect(document.body.textContent).toContain('−25%');
  render({ ...report, previous: { ...totals, views: 0 } }, '24h');
  expect(document.body.textContent).toContain('Previous 24 hours · 0');
  expect(document.body.textContent).not.toMatch(/Infinity|NaN/);
});

it('offers setup guidance for empty reports and renders a distinct retry message for failed queries', () => {
  render({ ...report, current: { views: 0, visitors: 0, visits: 0, bounceRate: null, durationSeconds: null }, previous: null }, '7d');
  expect(document.querySelector('a[href="/docs/install#hosted-pixel"]')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/Previous|NaN/);
  render(null, '7d');
  expect(document.querySelector('[role="status"]')?.textContent).toContain('could not load');
  expect(document.body.textContent).not.toContain('No browser page views');
});
