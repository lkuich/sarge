import { ArrowDownRight, ArrowUpRight, BarChart3, ChevronDown, CircleHelp, FileText, Globe2, List, Megaphone, type LucideIcon } from 'lucide-react';
import { Card, CardContent, CardHeader } from './ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import type { TrafficPeriod, TrafficReport, trafficWindow } from '../lib/project-traffic';

interface Props {
  report: TrafficReport | null;
  window: ReturnType<typeof trafficWindow>;
  overviewHref: string;
}

const count = new Intl.NumberFormat('en-US');
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const metrics = [
  ['visitors', 'Visitors'], ['visits', 'Visits'], ['bounceRate', 'Bounce rate'], ['durationSeconds', 'Avg. observed duration'],
] as const;
const summaryClass = 'flex w-fit cursor-pointer list-none items-center gap-1.5 rounded-sm py-1 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden';

function formatMetric(key: keyof TrafficPeriod, value: number | null) {
  if (value === null) return '—';
  if (key === 'bounceRate') return `${Number(value.toFixed(1))}%`;
  if (key === 'durationSeconds') {
    const seconds = Math.round(value);
    return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  }
  return count.format(value);
}

interface RankingRow {
  label: string;
  value: number;
  tags?: [string, string];
}

function Ranking({ title, icon: Icon, dimension, unit, rows, empty }: {
  title: string; icon: LucideIcon; dimension: string; unit: string; rows: RankingRow[]; empty: string;
}) {
  return <Card className="h-full min-w-0 gap-0 py-0">
    <CardHeader className="flex flex-row items-center gap-2.5 border-b px-4 py-4 sm:px-5">
      <Icon aria-hidden="true" className="size-4 text-muted-foreground" />
      <h3 className="text-[15px] font-semibold tracking-tight">{title}</h3>
    </CardHeader>
    <CardContent className="px-4 pb-3 sm:px-5">
      {rows.length ? <Table aria-label={title} className="table-fixed">
        <TableHeader><TableRow className="border-0 hover:bg-transparent">
          <TableHead scope="col" className="h-9 px-0 text-[11px] font-medium text-muted-foreground">{dimension}</TableHead>
          <TableHead scope="col" className="h-9 w-[32%] px-0 text-right text-[11px] font-medium text-muted-foreground">{unit}</TableHead>
        </TableRow></TableHeader>
        <TableBody>{rows.map((row, index) => <TableRow key={index} className="border-0 hover:bg-transparent">
          <TableCell className="relative py-2 pr-2 pl-2.5 whitespace-normal">
            {row.tags ? <div className="text-xs leading-5 text-muted-foreground">
              <span className="block font-medium text-foreground [overflow-wrap:anywhere]">{row.label}</span>
              <span className="[overflow-wrap:anywhere]"><span className="sr-only">Source </span>{row.tags[0]} <span aria-hidden="true">/</span> <span className="sr-only">Medium </span>{row.tags[1]}</span>
            </div> : <>
              <span aria-hidden="true" className="absolute inset-y-1 left-0 rounded-r-sm border-l-2 border-primary/45 bg-primary/[0.075] dark:bg-primary/15"
                style={{ width: `${100 * row.value / Math.max(1, rows[0].value)}%` }} />
              <span className="relative text-[13px] [overflow-wrap:anywhere]">{row.label}</span>
            </>}
          </TableCell>
          <TableCell className="px-0 text-right font-mono text-xs tabular-nums">{count.format(row.value)}</TableCell>
        </TableRow>)}</TableBody>
      </Table> : <p className="py-6 text-sm text-muted-foreground">{empty}</p>}
    </CardContent>
  </Card>;
}

function PageViewTrend({ trend, hourly }: { trend: TrafficReport['trend']; hourly: boolean }) {
  const peak = Math.max(1, ...trend.map(point => point.views));
  const tickUnit = Math.max(1, 10 ** (Math.floor(Math.log10(peak)) - 1));
  const ceiling = peak === 1 ? 1 : 2 * tickUnit * Math.ceil(peak / (2 * tickUnit));
  const levels = peak === 1 ? [1, 0] : [ceiling, ceiling / 2, 0];
  const date = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric',
    ...(hourly ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' as const } : {}) });
  const buckets = trend.map(({ start, views }) => ({ label: date.format(new Date(start)), views, start }));
  const middle = Math.floor((buckets.length - 1) / 2);

  return <figure className="min-w-0">
    <figcaption className="mb-5 flex items-center justify-between gap-2">
      <span className="flex items-center gap-2 text-xs font-semibold"><span aria-hidden="true" className="size-2 rounded-[2px] bg-primary" />Page views by {hourly ? 'hour' : 'day'}</span>
      <span className="font-mono text-[10px] text-muted-foreground">UTC</span>
    </figcaption>
    <div aria-hidden="true" className="relative mr-10 h-32 sm:h-36">
      <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
        {levels.map(value => <div key={value} className="relative border-t border-dashed border-foreground/15">
          <span className="absolute top-0 left-full w-10 -translate-y-1/2 pl-2 font-mono text-[10px] leading-none text-muted-foreground">{compact.format(value)}</span>
        </div>)}
      </div>
      <div className="absolute inset-0 flex items-end">
        {buckets.map((point, index) => <div key={point.start} className="group/bar relative flex h-full min-w-0 flex-1 items-end justify-center"
          title={`${point.label} UTC · ${count.format(point.views)} views`}>
          {point.views > 0 && <div className={'w-[70%] max-w-14 rounded-t-[3px] border-t-2 border-primary bg-linear-to-b group-hover/bar:from-primary group-hover/bar:to-primary/75 ' +
            (point.views === peak ? 'from-primary to-primary/75' : 'from-primary/65 to-primary/40')}
            style={{ height: `${100 * point.views / ceiling}%`, minHeight: 2 }} />}
          <span className={'pointer-events-none absolute bottom-full z-10 mb-1 hidden w-max rounded-md bg-foreground px-2 py-1 text-[11px] text-background group-hover/bar:block ' +
            (index < middle ? 'left-0' : 'right-0')}>{point.label} · {count.format(point.views)}</span>
        </div>)}
      </div>
    </div>
    <div aria-hidden="true" className="relative mt-2 mr-10 flex justify-between gap-2 font-mono text-[10px] text-muted-foreground">
      <span>{buckets[0]?.label}</span>
      {middle > 0 && buckets.length > 3 && <span className="absolute hidden -translate-x-1/2 sm:inline" style={{ left: `${100 * (middle + 0.5) / buckets.length}%` }}>{buckets[middle].label}</span>}
      {buckets.length > 1 && <span>{buckets.at(-1)?.label}</span>}
    </div>
    <details className="group/counts mt-2">
      <summary className={summaryClass}><List aria-hidden="true" className="size-3.5" />View counts<ChevronDown aria-hidden="true" className="size-3 group-open/counts:rotate-180" /></summary>
      <p className="my-2 text-xs text-muted-foreground">The first and last bars cover the portion of the UTC {hourly ? 'hour' : 'day'} inside this range.</p>
      <dl className="grid max-h-48 grid-cols-[1fr_auto] overflow-y-auto rounded-lg border px-3 text-xs">
        {buckets.map(point => <div className="contents" key={point.start}><dt className="border-b py-1.5">{point.label} UTC</dt><dd className="border-b py-1.5 text-right font-mono">{count.format(point.views)}</dd></div>)}
      </dl>
    </details>
  </figure>;
}

const tagLabel = (value: string | null) => value === null ? '—' : new URLSearchParams(`tag=${value}`).get('tag')!;

export function TrafficOverview({ report, window, overviewHref }: Props) {
  const { selected, available } = window;
  const previousViews = report?.previous?.views;
  const change = report && previousViews ? (report.current.views / previousViews - 1) * 100 : null;
  const TrendIcon = change !== null && change < 0 ? ArrowDownRight : ArrowUpRight;
  return <section aria-labelledby="traffic-heading" className="mb-6 grid min-w-0 gap-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="traffic-heading" className="text-2xl font-semibold tracking-tight">Website traffic</h2>
      <nav aria-label="Traffic date range" className="inline-flex gap-0.5 rounded-lg border bg-muted/65 p-0.5">
        {available.map(range => <a key={range.key} aria-current={range.key === selected.key ? 'page' : undefined}
          href={`${overviewHref}${overviewHref.includes('?') ? '&' : '?'}trafficRange=${range.key}`}
          className="rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-[current=page]:bg-card aria-[current=page]:text-foreground aria-[current=page]:shadow-sm">{range.label}</a>)}
      </nav>
    </header>

    <Card className="gap-0 py-0">
      {report ? <>
        <div className="grid items-start gap-6 bg-linear-to-br from-primary/[0.045] via-card to-card p-5 sm:p-6 md:grid-cols-[minmax(13rem,1fr)_minmax(0,2.4fr)] md:gap-8 lg:p-7">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-sm font-medium"><BarChart3 aria-hidden="true" className="size-4 text-primary" />Page views</h3>
            <p className="mt-2 text-[clamp(2.5rem,5vw,4rem)] leading-none font-medium tracking-[-0.065em] tabular-nums [overflow-wrap:anywhere]">{count.format(report.current.views)}</p>
            {report.previous && <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
              {change !== null && Math.abs(change) >= 0.1 && <span className="inline-flex items-center gap-1 rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium tabular-nums text-primary dark:text-foreground">
                <TrendIcon aria-hidden="true" className="size-3" />{change > 0 ? '+' : '−'}{Number(Math.abs(change).toFixed(1))}%
              </span>}
              <span className="text-xs text-muted-foreground">Previous {selected.label} · {count.format(report.previous.views)}</span>
            </div>}
          </div>
          {report.current.views > 0 ? <PageViewTrend trend={report.trend} hourly={selected.key === '24h'} /> :
            <div className="rounded-lg border border-dashed p-5">
              <p className="font-medium">No browser page views in the last {selected.label}.</p>
              <a className="mt-2 inline-block text-xs text-primary underline underline-offset-4" href="/docs/install#hosted-pixel">Check page-view tracking</a>
            </div>}
        </div>
        <dl className="grid grid-cols-2 overflow-hidden border-y bg-border gap-px sm:grid-cols-4">
          {metrics.map(([key, label]) => <div key={key} className="min-w-0 bg-card px-4 py-4 sm:px-5 lg:px-7">
            <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
            <dd className="mt-1.5 text-[clamp(1.35rem,2.6vw,2rem)] leading-tight font-medium tracking-tight tabular-nums [overflow-wrap:anywhere]">{formatMetric(key, report.current[key])}</dd>
            {report.previous && <dd className="mt-1 text-xs text-muted-foreground" title={`Previous ${selected.label}`}>Previously {formatMetric(key, report.previous[key])}</dd>}
          </div>)}
        </dl>
        <details className="group/definitions px-4 py-1.5 sm:px-6">
          <summary className={summaryClass}><CircleHelp aria-hidden="true" className="size-3.5" />How visits are counted<ChevronDown aria-hidden="true" className="size-3 group-open/definitions:rotate-180" /></summary>
          <p className="mt-1 max-w-prose pb-3 text-xs leading-relaxed text-muted-foreground">Visitors are distinct browser IDs. Within each period, a gap of 30 minutes or more between views starts a new visit. A visit with one view counts as a bounce and lasts zero observed seconds. Duration runs from the first recorded view to the last.</p>
        </details>
      </> : <p role="status" className="p-6 text-sm text-muted-foreground">Traffic analytics could not load. Refresh the page to try again.</p>}
    </Card>

    {report && report.current.views > 0 && <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <Ranking icon={FileText} title="Top pages" dimension="Page" unit="Views" rows={report.pages.map(row => ({ label: row.path, value: row.views }))} empty="No page paths recorded." />
      <Ranking icon={Globe2} title="Referring sites" dimension="Site" unit="Visits" rows={report.referrers.map(row => ({ label: row.hostname, value: row.visits }))} empty="No external referrers recorded on landing." />
      <div className="sm:col-span-2 lg:col-span-1">
        <Ranking icon={Megaphone} title="UTM campaigns" dimension="Campaign · Source / Medium" unit="Visits" rows={report.campaigns.map(row => ({
          label: tagLabel(row.campaign), tags: [tagLabel(row.source), tagLabel(row.medium)], value: row.visits,
        }))} empty="No UTM tags recorded on landing." />
      </div>
    </div>}
  </section>;
}
