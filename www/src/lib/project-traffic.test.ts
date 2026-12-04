// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { trafficSql, trafficWindow, type TrafficReport } from './project-traffic';

it('offers ranges and complete comparisons within the owning plan retention', () => {
  expect(trafficWindow('free', '30d').available.map(range => range.key)).toEqual(['24h', '7d']);
  expect(trafficWindow('free', '30d')).toMatchObject({ selected: { key: '7d' }, compare: false });
  expect(trafficWindow('free', '24h').compare).toBe(true);
  expect(trafficWindow('starter', '30d').compare).toBe(false);
  expect(trafficWindow('growth', '30d').compare).toBe(true);
  expect(trafficWindow('scale', '30d').compare).toBe(true);
  expect(trafficWindow('unknown', 'invalid').selected.key).toBe('7d');
});

// Point TRAFFIC_TEST_PGHOST at a test Postgres. Temporary tables shadow the application tables.
describe.skipIf(!process.env.TRAFFIC_TEST_PGHOST)('Postgres traffic report', () => {
  function report(seed: string, days = 1, compare = true): TrafficReport {
    const result = execFileSync('psql', ['-XqAt', '-v', 'ON_ERROR_STOP=1', '-d', 'postgres'], {
      env: { ...process.env, PGHOST: process.env.TRAFFIC_TEST_PGHOST },
      encoding: 'utf8', input: `
        BEGIN;
        SET LOCAL TIME ZONE 'UTC';
        CREATE TEMP TABLE "Workspace" (id text PRIMARY KEY, "planId" text);
        CREATE TEMP TABLE "Site" (id text PRIMARY KEY, "workspaceId" text, "customDomain" text);
        INSERT INTO "Workspace" VALUES ('workspace', 'free');
        INSERT INTO "Site" VALUES ('site', 'workspace', 'sarge.shop.example');
        CREATE TEMP TABLE "Event" (
          id int GENERATED ALWAYS AS IDENTITY, "siteId" text DEFAULT 'site', "siteEnvironmentId" text DEFAULT 'env',
          name text DEFAULT 'page.view', source text DEFAULT 'browser', properties jsonb DEFAULT '{}',
          "userId" text DEFAULT 'visitor', "sessionId" text, "occurredAt" timestamp DEFAULT now(),
          url text DEFAULT 'https://shop.example/', referrer text
        );
        ${seed}
        PREPARE report(text, int, boolean) AS SELECT row_to_json(result) FROM (${trafficSql}) result;
        EXECUTE report('env', ${days}, ${compare});
        ROLLBACK;`,
    });
    return JSON.parse(result);
  }

  it('reconstructs visits at the inactivity boundary, credits landings and isolates both periods', () => {
    const data = report(`
      INSERT INTO "Event" ("occurredAt", "sessionId", url, referrer) VALUES
        (now() - interval '2 hours', '1', 'https://shop.example/cart?utm_campaign=Spring+sale&utm_source=mail&utm_medium=email&secret=private#hash', 'https://search.example/path?private'),
        (now() - interval '115 minutes', '2', 'https://shop.example/cart?utm_campaign=wrong', 'https://wrong.example/'),
        (now() - interval '85 minutes', '3', 'https://shop.example/#?utm_campaign=wrong', 'https://www.shop.example/cart'),
        (now() - interval '24 hours 1 minute', '4', 'https://shop.example/old', NULL);
      INSERT INTO "Event" (name, source, properties, "siteEnvironmentId", url, "occurredAt") VALUES
        ('page.view', 'server', '{}', 'env', 'https://shop.example', now() - interval '1 minute'),
        ('page.view', 'browser', '{"sarge_test":true}', 'env', 'https://shop.example', now() - interval '1 minute'),
        ('meta.pixel.fire', 'browser', '{}', 'env', 'https://shop.example', now() - interval '1 minute'),
        ('page.view', 'browser', '{}', 'other', 'https://shop.example', now() - interval '1 minute'),
        ('page.view', 'browser', '{}', 'env', 'https://foreign.example', now() - interval '1 minute');
    `);
    expect(data.current).toEqual({ views: 3, visitors: 1, visits: 2, bounceRate: 50, durationSeconds: 150 });
    expect(data.previous).toEqual({ views: 1, visitors: 1, visits: 1, bounceRate: 100, durationSeconds: 0 });
    expect(data.pages).toEqual([{ path: '/cart', views: 2 }, { path: '/', views: 1 }]);
    expect(data.referrers).toEqual([{ hostname: 'search.example', visits: 1 }]);
    expect(data.campaigns).toEqual([{ campaign: 'Spring%20sale', source: 'mail', medium: 'email', visits: 1 }]);
    expect(data.trend.reduce((sum, point) => sum + point.views, 0)).toBe(3);
    expect(JSON.stringify(data)).not.toMatch(/private|secret|wrong/);
  });

  it('combines equivalent URL encodings before ranking campaigns', () => {
    const data = report(`
      INSERT INTO "Event" ("userId", "occurredAt", url) VALUES
        ('a', now() - interval '1 hour', 'https://shop.example/?utm_campaign=Big+Sale&utm_source=news'),
        ('b', now() - interval '1 hour', 'https://shop.example/?utm_campaign=%42ig%20Sale&utm_source=%6Eews'),
        ('c', now() - interval '1 hour', 'https://shop.example/?utm_campaign=100%');
    `);
    expect(data.campaigns.map(row => row.visits)).toEqual([2, 1]);
    expect(data.campaigns[1].campaign).toBe('100%');
  });

  it('uses zero-filled buckets and undefined rates for a retained period with no traffic', () => {
    const data = report(`INSERT INTO "Event" ("occurredAt") VALUES (now() - interval '8 days'), (now() + interval '1 hour');`, 7, false);
    expect(data.current).toEqual({ views: 0, visitors: 0, visits: 0, bounceRate: null, durationSeconds: null });
    expect(data.previous).toBeNull();
    expect(data.trend.length).toBeGreaterThanOrEqual(7);
    expect(data.trend.every(point => point.views === 0)).toBe(true);
  });

  it('enforces the current database retention even if the range was selected before a downgrade', () => {
    const data = report(`INSERT INTO "Event" ("occurredAt") VALUES (now() - interval '2 days'), (now() - interval '8 days');`, 30, false);
    expect(data.current.views).toBe(1);
  });

  it('splits visits at the reporting boundary and ranks only the top ten rows', () => {
    const data = report(`
      INSERT INTO "Event" ("occurredAt", url)
      SELECT now() - interval '1 hour', 'https://shop.example/p' || n FROM generate_series(1, 12) AS n;
      INSERT INTO "Event" ("occurredAt", url) VALUES
        (now() - interval '24 hours 1 minute', 'https://shop.example/previous'),
        (now() - interval '24 hours', 'https://shop.example/first'),
        (now() - interval '8 days', 'https://shop.example/expired');
    `);
    expect(data.current).toMatchObject({ views: 13, visitors: 1, visits: 2 });
    expect(data.previous).toMatchObject({ views: 1, visits: 1 });
    expect(data.pages).toHaveLength(10);
  });
});
