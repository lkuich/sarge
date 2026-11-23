import React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SessionFlowExplorer } from "./SessionFlowExplorer";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@xyflow/react", () => ({
  Background: () => null,
  BackgroundVariant: { Dots: "dots" },
  Controls: () => null,
  MarkerType: { ArrowClosed: "arrowclosed" },
  MiniMap: () => null,
  ReactFlow: ({
    children,
    nodes = [],
    edges = [],
    onNodeClick,
  }: {
    children: React.ReactNode;
    nodes?: Array<{
      id: string;
      data: { label: React.ReactNode };
      position?: { x: number; y: number };
      style?: Record<string, unknown>;
    }>;
    edges?: Array<{ id: string; style?: Record<string, unknown> }>;
    onNodeClick?: (event: unknown, node: unknown) => void;
  }) => (
    <div>
      {nodes.map((node) => (
        <div
          key={node.id}
          data-flow-node={node.id}
          data-flow-position={JSON.stringify(node.position ?? {})}
          data-flow-style={JSON.stringify(node.style ?? {})}
          onClick={() => onNodeClick?.({}, node)}
        >
          {node.data.label}
        </div>
      ))}
      {edges.map((edge) => (
        <div key={edge.id} data-flow-edge={edge.id} data-flow-style={JSON.stringify(edge.style ?? {})} />
      ))}
      {children}
    </div>
  ),
}));

const events = [
  event("complete-page", "page.view", "complete", 0),
  event("complete-conversion", "checkout.started", "complete", 1),
  event("complete-watchdog", "meta.pixel.fire", "complete", 2),
  event("complete-custom", "discount.applied", "complete", 3),
  event("missing-custom-page", "page.view", "missing-custom", 4),
  event("missing-custom-conversion", "purchase.completed", "missing-custom", 5),
  event("missing-custom-watchdog", "google.tag.fire", "missing-custom", 6),
  event("page-only", "page.view", "page-only", 7),
];

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root?.unmount());
  }
  vi.restoreAllMocks();
  root = null;
  container?.remove();
  container = null;
});

describe("SessionFlowExplorer event filters", () => {
  it("shows matching journeys by user or session while respecting categories, traffic, and time", () => {
    render(<SessionFlowExplorer events={[
      event('buyer-page', 'page.view', 'buyer', 0),
      event('buyer-purchase', 'purchase.completed', 'buyer', 1),
      event('buyer-watchdog', 'data_layer.push', 'buyer', 2),
      { ...event('other-session', 'page.view', 'other-session', 3), userId: 'user-buyer' },
      { ...event('test-page', 'page.view', 'buyer', 4), properties: { sarge_test: true } },
      event('old-page', 'page.view', 'buyer', -90),
      event('nonbuyer-page', 'page.view', 'nonbuyer', 5),
    ]} />);
    selectEventNames('purchase.completed');
    const visibleEventIds = () => Array.from(container!.querySelectorAll('[data-flow-node^="event:"]'))
      .map(node => node.getAttribute('data-flow-node'));
    expect(visibleEventIds()).toEqual(['event:buyer-purchase']);
    const checkbox = container!.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(checkbox.checked).toBe(false);
    act(() => { checkbox.click(); });
    expect(visibleEventIds()).toEqual(['event:buyer-page', 'event:buyer-purchase', 'event:other-session']);
    act(() => { buttonNamed('Watchdog')!.click(); });
    expect(visibleEventIds()).toEqual(['event:buyer-page', 'event:buyer-purchase', 'event:buyer-watchdog', 'event:other-session']);
    act(() => { buttonNamed('Session')!.click(); });
    expect(visibleEventIds()).toEqual(['event:buyer-page', 'event:buyer-purchase', 'event:buyer-watchdog']);
    act(() => { buttonNamed('Watchdog')!.click(); });
    expect(visibleEventIds()).toEqual(['event:buyer-page', 'event:buyer-purchase']);
    act(() => { checkbox.click(); });
    expect(visibleEventIds()).toEqual(['event:buyer-purchase']);
    act(() => { checkbox.click(); buttonNamed('Conversion')!.click(); });
    expect(visibleEventIds()).toEqual([]);
  });

  it("selects observed names with OR matching, removes chips, and combines with other filters", () => {
    render(<SessionFlowExplorer events={events} />);
    selectEventNames('checkout.started', 'purchase.completed');
    expect(container?.querySelector('[data-flow-node="event:complete-conversion"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:missing-custom-conversion"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:complete-page"]')).toBeNull();
    expect(container?.querySelector('[data-flow-node="event:complete-custom"]')).toBeNull();
    expect(container?.textContent).toContain('2 loaded users');
    act(() => { container?.querySelector<HTMLButtonElement>('[aria-label="Remove checkout.started"]')?.click(); });
    expect(container?.querySelector('[data-flow-node="event:complete-conversion"]')).toBeNull();
    expect(container?.querySelector('[data-flow-node="event:missing-custom-conversion"]')).not.toBeNull();
    selectEventNames('checkout.started');
    act(() => { buttonNamed('Session')?.click(); });
    expect(container?.querySelector('[data-flow-node="event:complete-conversion"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:missing-custom-conversion"]')).not.toBeNull();
    act(() => { buttonNamed('Conversion')?.click(); });
    expect(container?.querySelector('[data-flow-node="event:complete-conversion"]')).toBeNull();
    expect(container?.querySelector('[data-flow-node="event:missing-custom-conversion"]')).toBeNull();
    act(() => { buttonNamed('Clear event names')?.click(); });
    expect(buttonNamed('All event names')).toBeDefined();
    expect(container?.querySelector('[data-flow-node="event:complete-page"]')).not.toBeNull();
  });

  it("treats explicitly marked link clicks as conversions instead of custom events", () => {
    render(<SessionFlowExplorer events={[
      { ...event("github-goal", "github.click", "links", 0), properties: { conversion: true } },
      { ...event("railway-goal", "railway.click", "links", 1), properties: { conversion: true } },
      { ...event("unmarked-link", "github.click", "links", 2), properties: { conversion: "true" } },
    ]} />);
    act(() => { buttonNamed("Custom")?.click(); });
    expect(container?.querySelector('[data-flow-node="event:github-goal"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:railway-goal"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:unmarked-link"]')).toBeNull();
    expect(container?.querySelector('[data-flow-node="event:github-goal"]')?.getAttribute('data-flow-style')).toContain('--color-success');
    act(() => { buttonNamed("Conversion")?.click(); });
    expect(container?.querySelector('[data-flow-node="event:github-goal"]')).toBeNull();
    expect(container?.querySelector('[data-flow-node="event:railway-goal"]')).toBeNull();
  });

  it("defaults event category filters to selected without watchdog events", () => {
    render(<SessionFlowExplorer events={events} />);

    expect(container?.textContent).toContain("3 loaded users");
    expect(hasButtonNamed("All")).toBe(false);
    expect(buttonNamed("Conversion")?.getAttribute("aria-pressed")).toBe("true");
    expect(buttonNamed("Page views")?.getAttribute("aria-pressed")).toBe("true");
    expect(buttonNamed("Watchdog")?.getAttribute("aria-pressed")).toBe("false");
    expect(buttonNamed("Custom")?.getAttribute("aria-pressed")).toBe("true");
    expect(container?.querySelector('[data-flow-node="event:complete-watchdog"]')).toBeNull();
    expect(container?.querySelector('[data-flow-node="event:missing-custom-watchdog"]')).toBeNull();
  });

  it("uses color to distinguish selected flow toggles", () => {
    render(<SessionFlowExplorer events={events} />);

    expect(modeButtonLabels()).toEqual(["User", "Session"]);
    expect(buttonNamed("Session")?.className).not.toContain("bg-primary");
    expect(buttonNamed("Session")?.getAttribute("aria-pressed")).toBe("false");
    expect(buttonNamed("User")?.className).toContain("bg-primary");
    expect(buttonNamed("User")?.getAttribute("aria-pressed")).toBe("true");
    expect(buttonNamed("Conversion")?.className).toContain("bg-primary");
    expect(buttonNamed("All time")?.getAttribute("aria-pressed")).toBe("false");
    expect(buttonNamed("Last hour")?.className).toContain("bg-primary");
    expect(buttonNamed("Last hour")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("defaults to real traffic and can switch to impersonation test traffic", () => {
    render(<SessionFlowExplorer events={[...trafficEvents("real-flow"), ...trafficEvents("test-flow", true)]} />);

    expect(container?.textContent).toContain("1 loaded users");
    expect(container?.textContent).toContain("real-flow");
    expect(container?.textContent).not.toContain("test-flow");
    expect(buttonNamed("Real traffic")?.getAttribute("aria-pressed")).toBe("true");
    expect(buttonNamed("Test traffic")?.getAttribute("aria-pressed")).toBe("false");

    act(() => {
      buttonNamed("Test traffic")?.click();
    });

    expect(container?.textContent).toContain("1 loaded users");
    expect(container?.textContent).toContain("test-flow");
    expect(container?.textContent).not.toContain("real-flow");
    expect(buttonNamed("Real traffic")?.getAttribute("aria-pressed")).toBe("false");
    expect(buttonNamed("Test traffic")?.getAttribute("aria-pressed")).toBe("true");
  });

  it("shows test sessions when all category chips are selected and some event categories are absent", () => {
    render(<SessionFlowExplorer events={sparseTrafficEvents("test-flow", true)} />);

    act(() => {
      buttonNamed("Test traffic")?.click();
    });

    expect(container?.textContent).toContain("1 loaded users");
    expect(container?.textContent).toContain("test-flow");
    expect(container?.textContent).toContain("2 of 2 events");
    expect(container?.textContent).toContain("1 visible");
  });

  it("keeps flows visible when one event category is toggled off", () => {
    render(<SessionFlowExplorer events={events} />);

    act(() => {
      buttonNamed("Conversion")?.click();
    });

    expect(buttonNamed("Conversion")?.getAttribute("aria-pressed")).toBe("false");
    expect(container?.textContent).toContain("3 loaded users");
    expect(container?.textContent).toContain("3 visible");
    expect(container?.querySelector('[data-flow-node="event:complete-conversion"]')).toBeNull();
    expect(container?.querySelector('[data-flow-node="event:missing-custom-conversion"]')).toBeNull();
    expect(container?.querySelector('[data-flow-node="event:page-only"]')).not.toBeNull();
  });

  it("can enable watchdog events from the event category filters", () => {
    render(<SessionFlowExplorer events={events} />);

    act(() => {
      buttonNamed("Watchdog")?.click();
    });

    expect(buttonNamed("Watchdog")?.getAttribute("aria-pressed")).toBe("true");
    expect(container?.querySelector('[data-flow-node="event:complete-watchdog"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:missing-custom-watchdog"]')).not.toBeNull();
  });

  it("colors test traffic nodes and flow lines with the destructive chart color", () => {
    render(<SessionFlowExplorer events={sparseTrafficEvents("test-flow", true)} />);

    act(() => {
      buttonNamed("Test traffic")?.click();
    });

    act(() => {
      buttonNamed("Watchdog")?.click();
    });

    expect(flowStyle('[data-flow-node="group:user-test-flow"]')).toContain("--color-destructive");
    expect(flowStyle('[data-flow-node="event:test-flow-page"]')).toContain("--color-destructive");
    expect(flowStyle('[data-flow-edge="group:user-test-flow->event:test-flow-page"]')).toContain("--color-destructive");
    expect(flowStyle('[data-flow-edge="event:test-flow-page->event:test-flow-watchdog"]')).toContain(
      "--color-destructive",
    );
  });

  it("filters by sarge attribution params and shows them in event details", () => {
    render(
      <SessionFlowExplorer
        events={[
          {
            ...event("summer-page", "page.view", "summer-session", 0),
            ref: "summer-campaign",
            affiliate: "partner-42",
          },
          {
            ...event("winter-page", "page.view", "winter-session", 1),
            ref: "winter-campaign",
            affiliate: "partner-99",
          },
        ]}
      />,
    );

    const affiliateFilterInput = container?.querySelector<HTMLInputElement>('input[placeholder="partner-42"]');

    act(() => {
      if (!affiliateFilterInput) return;
      setInputValue(affiliateFilterInput, "partner-42");
      affiliateFilterInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.textContent).toContain("Ref/Campaign");
    expect(container?.textContent).toContain("Affiliate");
    expect(container?.querySelector('[data-flow-node="event:summer-page"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:winter-page"]')).toBeNull();

    act(() => {
      container?.querySelector<HTMLElement>('[data-flow-node="event:summer-page"]')?.click();
    });

    expect(container?.textContent).toContain("Ref/Campaign");
    expect(container?.textContent).toContain("summer-campaign");
    expect(container?.textContent).toContain("Affiliate");
    expect(container?.textContent).toContain("partner-42");
  });

  it("can filter by sarge params parsed from event URLs", () => {
    render(
      <SessionFlowExplorer
        events={[
          {
            ...event("url-param-page", "page.view", "url-param-session", 0),
            url: "https://example.com/ca?sarge_ref=summer-campaign&sarge_aff=partner-42",
          },
          {
            ...event("plain-page", "page.view", "plain-session", 1),
            url: "https://example.com/ca",
          },
        ]}
      />,
    );

    const refFilterInput = container?.querySelector<HTMLInputElement>('input[placeholder="summer-campaign"]');

    act(() => {
      if (!refFilterInput) return;
      setInputValue(refFilterInput, "summer-campaign");
      refFilterInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(container?.querySelector('[data-flow-node="event:url-param-page"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:plain-page"]')).toBeNull();

    act(() => {
      container?.querySelector<HTMLElement>('[data-flow-node="event:url-param-page"]')?.click();
    });

    expect(container?.textContent).toContain("summer-campaign");
    expect(container?.textContent).toContain("partner-42");
  });

  it("starts a new row for each page view while keeping the flow connected", () => {
    render(
      <SessionFlowExplorer
        events={[
          event("multi-page-page-1", "page.view", "multi-page", 0),
          event("multi-page-watchdog-1", "meta.pixel.fire", "multi-page", 1),
          event("multi-page-page-2", "page.view", "multi-page", 2),
          event("multi-page-conversion-2", "checkout.started", "multi-page", 3),
        ]}
      />,
    );

    act(() => {
      buttonNamed("Watchdog")?.click();
    });

    expect(flowPosition('[data-flow-node="event:multi-page-page-1"]')).toEqual({ x: 250, y: 0 });
    expect(flowPosition('[data-flow-node="event:multi-page-watchdog-1"]')).toEqual({ x: 500, y: 0 });
    expect(flowPosition('[data-flow-node="event:multi-page-page-2"]')).toEqual({ x: 250, y: 154 });
    expect(flowPosition('[data-flow-node="event:multi-page-conversion-2"]')).toEqual({ x: 500, y: 154 });
    expect(container?.querySelector('[data-flow-edge="event:multi-page-watchdog-1->event:multi-page-page-2"]')).not.toBeNull();
  });

  it("adds a user node before session nodes in session mode", () => {
    render(
      <SessionFlowExplorer
        events={[
          { ...event("session-a-page", "page.view", "session-a", 0), userId: "shared-user" },
          { ...event("session-a-watchdog", "meta.pixel.fire", "session-a", 1), userId: "shared-user" },
          { ...event("session-b-page", "page.view", "session-b", 2), userId: "shared-user" },
          { ...event("session-b-conversion", "checkout.started", "session-b", 3), userId: "shared-user" },
        ]}
      />,
    );

    act(() => {
      buttonNamed("Session")?.click();
    });

    expect(flowPosition('[data-flow-node="user:shared-user"]')).toEqual({ x: 0, y: 125 });
    expect(flowPosition('[data-flow-node="group:session-b"]')).toEqual({ x: 250, y: 0 });
    expect(flowPosition('[data-flow-node="group:session-a"]')).toEqual({ x: 250, y: 250 });
    expect(flowPosition('[data-flow-node="event:session-b-page"]')).toEqual({ x: 500, y: 0 });
    expect(container?.querySelector('[data-flow-edge="user:shared-user->group:session-b"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-edge="user:shared-user->group:session-a"]')).not.toBeNull();
  });

  it.each([false, true])("downloads the visible flow data with entire journey set to %s", async (showEntireJourney) => {
    const click = vi.fn();
    const append = vi.spyOn(document.body, "appendChild");
    const remove = vi.spyOn(document.body, "removeChild");
    const createObjectURL = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:flow-export");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string, options?: ElementCreationOptions) => {
      const element = document.createElementNS("http://www.w3.org/1999/xhtml", tagName, options) as HTMLElement;
      if (tagName === "a") {
        element.click = click;
      }
      return element;
    });

    render(<SessionFlowExplorer events={events} />);

    selectEventNames('page.view', 'checkout.started', 'purchase.completed');
    if (showEntireJourney) act(() => { container!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); });

    act(() => {
      buttonNamed("Export loaded JSON")?.click();
    });

    const blob = createObjectURL.mock.calls[0]?.[0] as Blob;
    const payload = JSON.parse(await blob.text());
    const link = append.mock.calls.find((call) => call[0].nodeName === "A")?.[0] as HTMLAnchorElement | undefined;

    expect(link?.download).toMatch(/^sarge-flow-user-/);
    expect(link?.download).toMatch(/\.json$/);
    expect(payload.schemaVersion).toBe(1);
    expect(payload.mode).toBe("user");
    expect(payload.filters.traffic).toBe("real");
    expect(payload.filters.eventCategories).toEqual(["conversion", "page", "custom"]);
    expect(payload.filters.eventNames).toEqual(['page.view', 'checkout.started', 'purchase.completed']);
    expect(payload.filters.showEntireJourney).toBe(showEntireJourney);
    expect(payload.graph.nodes.some((node: { id: string }) => node.id === "event:complete-watchdog")).toBe(false);
    expect(payload.graph.nodes.some((node: { id: string }) => node.id === "event:complete-custom")).toBe(showEntireJourney);
    expect(payload.visibleGroups).toHaveLength(3);
    expect(payload.visibleGroups[0].events[0]).toMatchObject({
      id: "page-only",
      name: "page.view",
      sessionId: "page-only",
    });
    expect(payload.graph.nodes.some((node: { id: string }) => node.id === "group:user-page-only")).toBe(true);
    expect(payload.graph.edges.some((edge: { source: string; target: string }) => edge.source && edge.target)).toBe(
      true,
    );
    expect(click).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:flow-export");
    expect(remove).toHaveBeenCalledWith(link);
  });

  it("shows a refresh action for reloading flow data", () => {
    const onRefresh = vi.fn();

    render(<SessionFlowExplorer events={events} onRefresh={onRefresh} />);

    expect(buttonNamed("Refresh")).not.toBeUndefined();

    act(() => {
      buttonNamed("Refresh")?.click();
    });

    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes flow data from the endpoint without navigating", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ events: [event("fresh-page", "page.view", "fresh-session", 10)] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<SessionFlowExplorer events={[event("stale-page", "page.view", "stale-session", 0)]} refreshEndpoint="/api/project-events/env_123?limit=80" />);

    expect(container?.textContent).toContain("stale-session");
    expect(container?.textContent).not.toContain("fresh-session");

    await act(async () => {
      buttonNamed("Refresh")?.click();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/project-events/env_123?limit=80", {
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    expect(container?.textContent).toContain("fresh-session");
    expect(container?.textContent).not.toContain("stale-session");
  });

  it("reloads flow data from the endpoint when the time window changes", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ events: [event("window-page", "page.view", "window-session", 20)] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<SessionFlowExplorer events={[event("current-page", "page.view", "current-session", 10)]} refreshEndpoint="/api/project-events/env_123?limit=80" />);

    expect(container?.querySelector('[data-flow-node="event:current-page"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:window-page"]')).toBeNull();

    await act(async () => {
      buttonNamed("Last 24h")?.click();
    });

    const requestedUrl = new URL(String(fetchMock.mock.calls[0]?.[0]), "https://example.com");

    expect(requestedUrl.pathname).toBe("/api/project-events/env_123");
    expect(requestedUrl.searchParams.get("limit")).toBe("80");
    expect(requestedUrl.searchParams.get("startAt")).toMatch(/^2026-06-19T12:10:00\.000Z$/);
    expect(requestedUrl.searchParams.has("endAt")).toBe(false);
    expect(container?.querySelector('[data-flow-node="event:window-page"]')).not.toBeNull();
    expect(container?.querySelector('[data-flow-node="event:current-page"]')).toBeNull();
  });

  it("offers a three-day time window preset", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ events: [event("three-day-page", "page.view", "three-day-session", 10)] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<SessionFlowExplorer events={[event("current-page", "page.view", "current-session", 10)]} refreshEndpoint="/api/project-events/env_123?limit=80" />);

    expect(buttonNamed("Last 3d")).not.toBeUndefined();

    await act(async () => {
      buttonNamed("Last 3d")?.click();
    });

    const requestedUrl = new URL(String(fetchMock.mock.calls[0]?.[0]), "https://example.com");

    expect(requestedUrl.searchParams.get("startAt")).toMatch(/^2026-06-17T12:10:00\.000Z$/);
    expect(buttonNamed("Last 3d")?.getAttribute("aria-pressed")).toBe("true");
    expect(container?.querySelector('[data-flow-node="event:three-day-page"]')).not.toBeNull();
  });

  it("keeps date controls available when a loaded time window has no events", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ events: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<SessionFlowExplorer events={[event("current-page", "page.view", "current-session", 10)]} refreshEndpoint="/api/project-events/env_123?limit=80" />);

    await act(async () => {
      buttonNamed("Last 24h")?.click();
    });

    expect(container?.textContent).toContain("No matching users in the loaded events.");
    expect(buttonNamed("Clear dates")).not.toBeUndefined();
  });

  it("marks the selected user as test traffic and replaces the flow data", async () => {
    const markedEvent = {
      ...event("manual-test-page", "page.view", "manual-test-session", 11),
      properties: {
        sarge_test: true,
        sarge_test_mode: "manual",
        sarge_test_subject_kind: "user",
        sarge_test_subject_id: "user-real-flow",
      },
    };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ events: [markedEvent], updatedCount: 2 }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <SessionFlowExplorer
        events={trafficEvents("real-flow")}
        refreshEndpoint="/api/project-events/env_123?limit=80"
        markTestEndpoint="/api/project-events/env_123/mark-test"
      />,
    );

    act(() => {
      container?.querySelector<HTMLElement>('[data-flow-node="group:user-real-flow"]')?.click();
    });

    await act(async () => {
      buttonNamed("Mark as test")?.click();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/project-events/env_123/mark-test", {
      method: "POST",
      cache: "no-store",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
      },
      body: JSON.stringify({ kind: "user", subjectId: "user-real-flow", limit: 80 }),
    });
    expect(container?.textContent).toContain("Marked 2 events as test.");
    expect(container?.querySelector('[data-flow-node="group:user-manual-test-session"]')).not.toBeNull();
    expect(container?.textContent).toContain("1 of 1 events");
    expect(buttonNamed("All traffic")?.getAttribute("aria-pressed")).toBe("true");
  });
});

function render(ui: React.ReactNode) {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);

  act(() => {
    root?.render(ui);
  });
}

function selectEventNames(...names: string[]) {
  act(() => { container!.querySelector<HTMLButtonElement>('[data-slot="dropdown-menu-trigger"]')!.click(); });
  for (const name of names) {
    const option = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]'))
      .find(item => item.textContent?.trim() === name);
    expect(option, `Observed event name ${name}`).toBeDefined();
    act(() => { option!.click(); });
    expect(option!.getAttribute('aria-checked')).toBe('true');
  }
  act(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
}

function hasButtonNamed(name: string) {
  return Boolean(buttonNamed(name));
}

function buttonNamed(name: string) {
  return Array.from(container?.querySelectorAll("button") ?? []).find(
    (button) => button.textContent?.trim() === name,
  );
}

function modeButtonLabels() {
  return Array.from(container?.querySelectorAll("button") ?? [])
    .map((button) => button.textContent?.trim())
    .filter((label) => label === "User" || label === "Session");
}

function flowStyle(selector: string) {
  return container?.querySelector<HTMLElement>(selector)?.dataset.flowStyle ?? "";
}

function flowPosition(selector: string) {
  return JSON.parse(container?.querySelector<HTMLElement>(selector)?.dataset.flowPosition ?? "{}");
}

function setInputValue(input: HTMLInputElement, value: string) {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  valueSetter?.call(input, value);
}

function event(id: string, name: string, sessionId: string, minute: number) {
  const occurredAt = new Date(Date.UTC(2026, 5, 20, 12, minute)).toISOString();

  return {
    id,
    name,
    occurredAt,
    receivedAt: occurredAt,
    sessionId,
    userId: `user-${sessionId}`,
    url: `https://example.com/${sessionId}`,
    properties: {},
  };
}

function trafficEvents(sessionId: string, testTraffic = false) {
  return [
    event(`${sessionId}-page`, "page.view", sessionId, 0),
    event(`${sessionId}-conversion`, "checkout.started", sessionId, 1),
    event(`${sessionId}-watchdog`, "meta.pixel.fire", sessionId, 2),
    event(`${sessionId}-custom`, "discount.applied", sessionId, 3),
  ].map((flowEvent) => ({
    ...flowEvent,
    properties: testTraffic
      ? {
          sarge_test: true,
          sarge_test_mode: "impersonation",
          sarge_tester_user_id: "tester-123",
          sarge_impersonated_user_id: sessionId,
        }
      : {},
  }));
}

function sparseTrafficEvents(sessionId: string, testTraffic = false) {
  return [
    event(`${sessionId}-page`, "page.view", sessionId, 0),
    event(`${sessionId}-watchdog`, "meta.pixel.fire", sessionId, 1),
  ].map((flowEvent) => ({
    ...flowEvent,
    properties: testTraffic
      ? {
          sarge_test: true,
          sarge_test_mode: "impersonation",
          sarge_tester_user_id: "tester-123",
          sarge_impersonated_user_id: sessionId,
        }
      : {},
  }));
}

describe('complete remote flow browsing', () => {
  it('refetches whole journeys when toggled or regrouped and preserves the mode while paging', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      events: [event('purchase', 'purchase.completed', 'buyer', 1), event('page', 'page.view', 'buyer', 0)],
      eventNames: ['purchase.completed', 'page.view'],
      totalEvents: 3, totalUsers: 1, totalSessions: 1, nextCursor: '["2026-06-20T12:00:00Z","page"]',
    }) });
    vi.stubGlobal('fetch', fetchMock);
    const lastParams = () => new URL(fetchMock.mock.calls.at(-1)![0], 'https://sarge.test').searchParams;
    try {
      render(<SessionFlowExplorer events={[]} refreshEndpoint="/api/project-events/env_123?limit=80&view=flow" />);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      selectEventNames('purchase.completed');
      act(() => { container!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(lastParams().get('journey')).toBe('user');
      expect(lastParams().getAll('eventNames')).toEqual(['purchase.completed']);
      expect(container?.querySelector('[data-flow-node="event:page"]')).not.toBeNull();
      await act(async () => { buttonNamed('Load more events')!.click(); });
      expect(lastParams().get('journey')).toBe('user');
      expect(lastParams().has('cursor')).toBe(true);
      act(() => { buttonNamed('Session')!.click(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(lastParams().get('journey')).toBe('session');
      expect(lastParams().has('cursor')).toBe(false);
      act(() => { container!.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(lastParams().has('journey')).toBe(false);
      expect(lastParams().getAll('eventNames')).toEqual(['purchase.completed']);
    } finally { vi.useRealTimers(); }
  });

  it('refetches event name filters and preserves them while paging and clearing', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      events: [event('purchase-1', 'purchase.completed', 'buyer-1', 0)],
      eventNames: ['checkout.started', 'Order, Paid', 'purchase.completed'],
      totalEvents: 2, totalUsers: 2, totalSessions: 2, nextCursor: '["2026-06-25T00:00:00Z","purchase-1"]',
    }) });
    vi.stubGlobal('fetch', fetchMock);
    try {
      render(<SessionFlowExplorer events={[]} refreshEndpoint="/api/project-events/env_123?limit=80&view=flow" />);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      selectEventNames('checkout.started', 'Order, Paid');
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      expect(new URL(fetchMock.mock.calls[1][0], 'https://sarge.test').searchParams.getAll('eventNames')).toEqual(['checkout.started', 'Order, Paid']);
      await act(async () => { buttonNamed('Load more events')?.click(); });
      const nextUrl = new URL(fetchMock.mock.calls[2][0], 'https://sarge.test');
      expect(nextUrl.searchParams.getAll('eventNames')).toEqual(['checkout.started', 'Order, Paid']);
      expect(nextUrl.searchParams.has('cursor')).toBe(true);
      act(() => { buttonNamed('Clear event names')?.click(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      const clearedUrl = new URL(fetchMock.mock.calls[3][0], 'https://sarge.test');
      expect(clearedUrl.searchParams.getAll('eventNames')).toEqual([]);
      expect(clearedUrl.searchParams.has('cursor')).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  it('loads filtered results, keeps exact totals, and appends the next page', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({
      events: [event('purchase-1', 'purchase.completed', 'buyer-1', 0)],
      totalEvents: 2, totalUsers: 2, totalSessions: 2, nextCursor: '["2026-06-25T00:00:00Z","purchase-1"]',
    }) }).mockResolvedValueOnce({ ok: true, json: async () => ({
      events: [event('purchase-2', 'purchase.completed', 'buyer-2', 1)],
      totalEvents: 2, totalUsers: 2, totalSessions: 2, nextCursor: null,
    }) });
    vi.stubGlobal('fetch', fetchMock);
    try {
      render(<SessionFlowExplorer events={[]} refreshEndpoint="/api/project-events/env_123?limit=80&view=flow" />);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      const firstUrl = new URL(fetchMock.mock.calls[0][0], 'https://sarge.test');
      expect(firstUrl.searchParams.get('traffic')).toBe('real');
      expect(firstUrl.searchParams.get('categories')).toBe('conversion,page,custom');
      expect(container?.textContent).toContain('1 loaded of 2 matching events');
      await act(async () => { buttonNamed('Load more events')?.click(); });
      expect(container?.textContent).toContain('2 loaded of 2 matching events');
      expect(container?.textContent).toContain('buyer-1');
      expect(container?.textContent).toContain('buyer-2');
      expect(buttonNamed('Load more events')).toBeUndefined();
      const nextUrl = new URL(fetchMock.mock.calls[1][0], 'https://sarge.test');
      expect(nextUrl.searchParams.get('endAt')).toBe(firstUrl.searchParams.get('endAt'));
      expect(nextUrl.searchParams.has('cursor')).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it('refetches category filters and reports failures without displaying a complete empty result', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({
      events: [], totalEvents: 0, totalUsers: 0, totalSessions: 0, nextCursor: null,
    }) }).mockResolvedValueOnce({ ok: false, json: async () => ({ error: 'Database unavailable' }) });
    vi.stubGlobal('fetch', fetchMock);
    try {
      render(<SessionFlowExplorer events={[]} refreshEndpoint="/api/project-events/env_123?limit=80&view=flow" />);
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      act(() => { buttonNamed('Page views')?.click(); });
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
      const url = new URL(fetchMock.mock.calls[1][0], 'https://sarge.test');
      expect(url.searchParams.get('categories')).toBe('conversion,custom');
      expect(container?.querySelector('[role="alert"]')?.textContent).toContain('Database unavailable');
      expect(container?.textContent).not.toContain('0 loaded of 0 matching events');
    } finally { vi.useRealTimers(); }
  });
});
