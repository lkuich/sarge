import { neon } from '@neondatabase/serverless';
import { buildPlanRetentionFilterSql, configuredHostEventSql, getPlanRetentionDays } from '@sarge/core';
import { realTrafficEventSql } from './flow-event-query';

const ranges = [
  { key: '24h', days: 1, label: '24 hours' },
  { key: '7d', days: 7, label: '7 days' },
  { key: '30d', days: 30, label: '30 days' },
] as const;

export function trafficWindow(planId: string, requested: string | null) {
  const retention = getPlanRetentionDays(planId) ?? Infinity;
  const available = ranges.filter(range => range.days <= retention);
  const selected = available.find(range => range.key === requested) ?? ranges[1];
  return { available, selected, compare: selected.days * 2 <= retention };
}

export interface TrafficPeriod {
  views: number;
  visitors: number;
  visits: number;
  bounceRate: number | null;
  durationSeconds: number | null;
}

export interface TrafficReport {
  current: TrafficPeriod;
  previous: TrafficPeriod | null;
  trend: { start: string; views: number }[];
  pages: { path: string; views: number }[];
  referrers: { hostname: string; visits: number }[];
  campaigns: { campaign: string | null; source: string | null; medium: string | null; visits: number }[];
}

const utm = (field: 'campaign' | 'source' | 'medium') =>
  `nullif(replace(substring(query from '(?:^|&)utm_${field}=([^&]*)'), '+', '%20'), '')`;

// Compare decoded URL bytes so equivalent spellings (sale, %73ale) rank together.
const tagBytes = (field: 'campaign' | 'source' | 'medium') => `
  (SELECT string_agg(coalesce(decode(parts[1], 'hex'), convert_to(parts[2], 'UTF8')), ''::bytea ORDER BY pos)
   FROM regexp_matches(${field}, '%([[:xdigit:]]{2})|([^%]+|%)', 'g') WITH ORDINALITY AS part(parts, pos))`;

// A visit starts or ends at a 30-minute gap. Summing gaps inside visits gives total observed duration.
export const trafficSql = `
  WITH bounds AS (
    SELECT now() AT TIME ZONE 'UTC' AS finish, make_interval(days => $2::int) AS span
  ), views AS MATERIALIZED (
    SELECT e.id, e."occurredAt" AS at, nullif(e."userId", '') AS visitor, e.url, e.referrer,
      e."occurredAt" >= b.finish - b.span AS current
    FROM "Event" e JOIN "Site" s ON s.id = e."siteId" JOIN "Workspace" w ON w.id = s."workspaceId"
    CROSS JOIN bounds b
    WHERE e."siteEnvironmentId" = $1 AND e.name = 'page.view' AND e.source = 'browser'
      AND e."occurredAt" >= b.finish - b.span * (CASE WHEN $3::boolean THEN 2 ELSE 1 END)
      AND e."occurredAt" < b.finish
      AND ${realTrafficEventSql('e')}
      AND ${buildPlanRetentionFilterSql('e."occurredAt"', 'w."planId"')}
      AND ${configuredHostEventSql('e', 's')}
  ), gaps AS (
    SELECT *, at - lag(at) OVER sequence AS before, lead(at) OVER sequence - at AS after
    FROM views WINDOW sequence AS (PARTITION BY current, visitor ORDER BY at, id)
  ), activity AS MATERIALIZED (
    SELECT *, visitor IS NOT NULL AND (before IS NULL OR before >= interval '30 minutes') AS entry,
      after IS NULL OR after >= interval '30 minutes' AS exit
    FROM gaps
  ), periods AS (
    SELECT p.current, jsonb_build_object(
      'views', count(a.id), 'visitors', count(DISTINCT visitor), 'visits', count(*) FILTER (WHERE entry),
      'bounceRate', 100.0 * count(*) FILTER (WHERE entry AND exit) / nullif(count(*) FILTER (WHERE entry), 0),
      'durationSeconds', coalesce(sum(extract(epoch FROM before)) FILTER (WHERE visitor IS NOT NULL AND NOT entry), 0)
        / nullif(count(*) FILTER (WHERE entry), 0)
    ) AS totals
    FROM (VALUES (true), (false)) p(current) LEFT JOIN activity a USING (current) GROUP BY p.current
  ), buckets AS (
    SELECT date_trunc(CASE WHEN $2 = 1 THEN 'hour' ELSE 'day' END, at) AS start, count(*) AS views
    FROM views WHERE current GROUP BY 1
  ), trend AS (
    SELECT tick AS start, coalesce(views, 0) AS views FROM bounds b
    CROSS JOIN LATERAL generate_series(date_trunc(CASE WHEN $2 = 1 THEN 'hour' ELSE 'day' END, b.finish - b.span),
      b.finish - interval '1 microsecond', CASE WHEN $2 = 1 THEN interval '1 hour' ELSE interval '1 day' END) tick
    LEFT JOIN buckets ON start = tick
  ), pages AS (
    SELECT coalesce(substring(url from '^https?://[^/?#]+(/[^?#]*)'), '/') AS path, count(*) AS views
    FROM views WHERE current AND url ~ '^https?://[^/?#]+' GROUP BY 1 ORDER BY views DESC, path LIMIT 10
  ), landings AS (
    SELECT substring(split_part(url, '#', 1) from '[?](.*)') AS query,
      substring(lower(referrer) from '^https?://(?:[^/?#@]*@)?(\\[[0-9a-f:.]+\\]|[^:/?#@]+)') AS hostname,
      substring(lower(url) from '^https?://([^:/?#]+)') AS site_host
    FROM activity WHERE current AND entry
  ), referrers AS (
    SELECT hostname, count(*) AS visits FROM landings
    WHERE hostname IS NOT NULL AND regexp_replace(hostname, '^www[.]', '') IS DISTINCT FROM regexp_replace(site_host, '^www[.]', '')
    GROUP BY hostname ORDER BY visits DESC, hostname LIMIT 10
  ), tags AS (
    SELECT ${utm('campaign')} AS campaign, ${utm('source')} AS source, ${utm('medium')} AS medium, count(*) AS visits
    FROM landings WHERE query IS NOT NULL GROUP BY 1, 2, 3
  ), campaigns AS (
    SELECT min(campaign) AS campaign, min(source) AS source, min(medium) AS medium, sum(visits) AS visits FROM tags
    WHERE coalesce(campaign, source, medium) IS NOT NULL
    GROUP BY ${tagBytes('campaign')}, ${tagBytes('source')}, ${tagBytes('medium')}
    ORDER BY visits DESC, campaign, source, medium LIMIT 10
  )
  SELECT (SELECT totals FROM periods WHERE current) AS current,
    (SELECT totals FROM periods WHERE NOT current AND $3) AS previous,
    (SELECT jsonb_agg(jsonb_build_object('start', to_char(start, 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), 'views', views) ORDER BY start) FROM trend) AS trend,
    coalesce((SELECT jsonb_agg(p ORDER BY views DESC, path) FROM pages p), '[]') AS pages,
    coalesce((SELECT jsonb_agg(r ORDER BY visits DESC, hostname) FROM referrers r), '[]') AS referrers,
    coalesce((SELECT jsonb_agg(c ORDER BY visits DESC, campaign, source, medium) FROM campaigns c), '[]') AS campaigns`;

export async function getProjectTraffic(databaseUrl: string, environmentId: string, window: ReturnType<typeof trafficWindow>) {
  const sql = neon(databaseUrl, { fetchOptions: { signal: AbortSignal.timeout(12_000) } });
  const [row] = await sql.query(trafficSql, [environmentId, window.selected.days, window.compare]);
  return row as TrafficReport;
}
