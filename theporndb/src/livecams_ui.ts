// ViewSpec picker & favourites UI page (/ether/view/livecams) and action
// handlers for pinning/unpinning models, refreshing the directory, and testing
// live public HLS streams.

import {
  CamSite,
  LiveCamRoom,
  LiveCamSettings,
  PinnedCamModel,
  formatViewers,
  getPinnedModels,
  listLiveRooms,
  normalizeUsername,
  parseChannelId,
  pinModel,
  resolveLiveStream,
  siteLabelFor,
  unpinModel,
} from "./livecams";

type ViewTab = "all" | "chaturbate" | "camsoda" | "pinned";

interface PickerRow {
  id: string;
  displayName: string;
  thumb: string;
  subject: string;
  statusLine: string;
  level: "ok" | "off";
  siteLabel: string;
  siteVariant: "default" | "secondary";
  viewersText: string;
  viewersTone: "default" | "muted";
  tagsText: string;
  pinLabel: string;
  pinAction: "cam_pin" | "cam_unpin";
  pinParams: Record<string, unknown>;
  pinVariant: "default" | "outline";
  testParams: Record<string, unknown>;
}

function queryParam(
  query: Record<string, string[] | string> | undefined,
  key: string,
): string {
  if (!query) return "";
  const raw = query[key];
  if (Array.isArray(raw)) return String(raw[0] || "").trim();
  return typeof raw === "string" ? raw.trim() : "";
}

function parseTab(raw: string): ViewTab {
  const v = raw.toLowerCase();
  if (v === "chaturbate" || v === "camsoda" || v === "pinned") return v;
  return "all";
}

function toPickerRow(
  room: LiveCamRoom | null,
  pin: PinnedCamModel | null,
  pinnedSet: Set<string>,
): PickerRow {
  const id = room ? room.id : pin!.id;
  const site: CamSite = room ? room.site : pin!.site;
  const username = room ? room.username : pin!.username;
  const displayName = room ? room.displayName : pin!.displayName;
  const thumb = room?.thumb || pin?.thumb || "";
  const isPinned = pinnedSet.has(id);
  const sLabel = siteLabelFor(site);

  const subject = room
    ? room.subject || `Live public room on ${sLabel}`
    : `Offline on ${sLabel}`;
  const statusLine = room
    ? isPinned
      ? `${sLabel} · Pinned`
      : sLabel
    : `${sLabel} · Pinned (offline)`;

  return {
    id,
    displayName,
    thumb,
    subject,
    statusLine,
    level: room ? "ok" : "off",
    siteLabel: sLabel,
    siteVariant: site === "chaturbate" ? "default" : "secondary",
    viewersText: room ? formatViewers(room.viewers) : "Offline",
    viewersTone: room ? "default" : "muted",
    tagsText: room && room.tags.length > 0 ? room.tags.slice(0, 4).join(", ") : room ? "Public" : "Saved channel",
    pinLabel: isPinned ? "Unpin" : "Pin",
    pinAction: isPinned ? "cam_unpin" : "cam_pin",
    // Avoid key name "username" in view data because Ether's view scrubber
    // redacts credential-like field names before sending to the console.
    pinParams: isPinned
      ? { id }
      : { id, site, handle: username, displayName, thumb },
    pinVariant: isPinned ? "outline" : "default",
    testParams: { id, displayName },
  };
}

export function buildLiveCamsView(
  query: Record<string, string[] | string> | undefined,
  settings: LiveCamSettings,
): { title: string; spec: Record<string, unknown>; data: Record<string, unknown> } {
  const tab = parseTab(queryParam(query, "tab"));
  const q = queryParam(query, "q");
  const pinned = getPinnedModels();
  const pinnedSet = new Set(pinned.map((p) => p.id));

  const fetchSite: "all" | CamSite =
    tab === "chaturbate" ? "chaturbate" : tab === "camsoda" ? "camsoda" : "all";

  const liveRes = listLiveRooms(settings, {
    site: fetchSite,
    query: tab === "pinned" ? "" : q,
    limit: Math.max(30, settings.camTopLimit || 30),
    viewBudget: true,
  });

  const liveById = new Map<string, LiveCamRoom>();
  for (const r of liveRes.rooms) {
    liveById.set(r.id, r);
  }

  let rows: PickerRow[] = [];
  if (tab === "pinned") {
    const qLower = q.toLowerCase();
    const matchedPinned = qLower
      ? pinned.filter(
          (p) =>
            p.username.includes(qLower) ||
            p.displayName.toLowerCase().includes(qLower) ||
            p.site.includes(qLower),
        )
      : pinned;
    rows = matchedPinned.map((p) => toPickerRow(liveById.get(p.id) || null, p, pinnedSet));
    // Show currently online pinned favourites at the top.
    rows.sort((a, b) => (a.level === b.level ? 0 : a.level === "ok" ? -1 : 1));
  } else {
    rows = liveRes.rooms.map((r) =>
      toPickerRow(r, pinned.find((p) => p.id === r.id) || null, pinnedSet),
    );
  }

  const liveTvTotal = pinned.length + Math.max(0, settings.camLiveTvIncludeTop || 0);
  const statusNotice =
    liveRes.warnings.length > 0
      ? liveRes.warnings.join(" · ")
      : "";

  const spec = {
    specVersion: 1,
    layout: "list",
    header: [
      {
        kind: "page-header",
        title: "$t:livecams_page_label",
        description: "$t:livecams_page_desc",
        actions: [
          {
            widget: "ether.actionButton",
            props: {
              label: "$t:livecams_refresh",
              action: "cam_refresh",
              variant: "outline",
            },
          },
        ],
      },
    ],
    body: [
      {
        kind: "grid",
        blocks: [
          {
            kind: "stat-tile",
            iconKey: "star",
            accent: "primary",
            label: "$t:livecams_stat_pinned",
            value: { $: "stats.pinned" },
          },
          {
            kind: "stat-tile",
            iconKey: "users",
            accent: "neutral",
            label: "$t:livecams_stat_live",
            value: { $: "stats.liveLoaded" },
          },
          {
            kind: "stat-tile",
            iconKey: "tv",
            accent: "neutral",
            label: "$t:livecams_stat_channels",
            value: { $: "stats.liveTvCount" },
          },
        ],
      },
      {
        kind: "filter-bar",
        leading: {
          kind: "toggle-links",
          divider: true,
          links: [
            { href: "?tab=all", label: "$t:livecams_tab_all", activeWhen: { $: "tabs.all" } },
            {
              href: "?tab=chaturbate",
              label: "$t:livecams_tab_chaturbate",
              activeWhen: { $: "tabs.chaturbate" },
            },
            {
              href: "?tab=camsoda",
              label: "$t:livecams_tab_camsoda",
              activeWhen: { $: "tabs.camsoda" },
            },
            {
              href: "?tab=pinned",
              label: "$t:livecams_tab_pinned",
              activeWhen: { $: "tabs.pinned" },
            },
          ],
        },
        controls: { search: true },
        searchPlaceholder: "$t:livecams_search_placeholder",
      },
      {
        kind: "text",
        when: { $: "hasNotice" },
        tone: "warning",
        content: { $: "notice" },
      },
      {
        kind: "table",
        variant: "app",
        rows: { $: "rows" },
        rowKey: { $: "id" },
        empty: {
          title: "$t:livecams_empty_title",
          description: "$t:livecams_empty_desc",
        },
        columns: [
          {
            header: "$t:livecams_col_model",
            cell: {
              kind: "widget",
              widget: "ether.channelRow",
              props: {
                name: { $: "displayName" },
                logo: { $: "thumb" },
                nowPlaying: { $: "subject" },
                group: { $: "statusLine" },
                level: { $: "level" },
              },
            },
          },
          {
            header: "$t:livecams_col_site",
            cell: {
              kind: "badge",
              field: { $: "siteLabel" },
              variant: { $: "siteVariant" },
            },
          },
          {
            header: "$t:livecams_col_viewers",
            align: "right",
            cell: {
              kind: "text",
              field: { $: "viewersText" },
              numeric: true,
              tone: { $: "viewersTone" },
            },
          },
          {
            header: "$t:livecams_col_tags",
            cell: {
              kind: "text",
              field: { $: "tagsText" },
              tone: "muted",
            },
          },
          {
            header: "$t:livecams_col_channel",
            align: "right",
            cell: {
              kind: "widget",
              widget: "ether.actionButton",
              props: {
                label: { $: "pinLabel" },
                action: { $: "pinAction" },
                params: { $: "pinParams" },
                variant: { $: "pinVariant" },
              },
            },
          },
          {
            header: "$t:livecams_col_stream",
            align: "right",
            cell: {
              kind: "widget",
              widget: "ether.actionButton",
              props: {
                label: "$t:livecams_test_stream",
                action: "cam_test_stream",
                params: { $: "testParams" },
                variant: "ghost",
              },
            },
          },
        ],
      },
      {
        kind: "panel",
        title: "$t:livecams_manual_title",
        hint: "$t:livecams_manual_hint",
        blocks: [
          {
            kind: "widget",
            widget: "ether.settingsForm",
            props: {
              action: "cam_add_manual",
              submitLabel: "$t:livecams_manual_submit",
              values: { $: "manualForm" },
              groups: { $: "manualGroups" },
            },
          },
        ],
      },
      {
        kind: "panel",
        title: "$t:livecams_privacy_title",
        blocks: [
          {
            kind: "text",
            content: "$t:livecams_privacy_note",
          },
        ],
      },
    ],
  };

  const data = {
    tabs: {
      all: tab === "all",
      chaturbate: tab === "chaturbate",
      camsoda: tab === "camsoda",
      pinned: tab === "pinned",
    },
    stats: {
      pinned: String(pinned.length),
      liveLoaded: String(liveRes.rooms.length),
      liveTvCount: String(liveTvTotal),
    },
    hasNotice: statusNotice.length > 0,
    notice: statusNotice,
    rows,
    manualForm: {
      site: settings.enableChaturbate ? "chaturbate" : "camsoda",
      handle: "",
    },
    manualGroups: [
      {
        id: "manual-pin",
        fields: [
          {
            key: "site",
            kind: "select",
            label: "Site",
            options: [
              { value: "chaturbate", label: "Chaturbate" },
              { value: "camsoda", label: "CamSoda" },
            ],
          },
          {
            key: "handle",
            kind: "text",
            label: "Model handle",
            placeholder: "model_name",
          },
        ],
      },
    ],
  };

  return { title: "$t:livecams_page_label", spec, data };
}

export function handleCamAction(
  action: string,
  body: Record<string, any>,
  settings: LiveCamSettings,
): { status: number; body: Record<string, unknown> } | null {
  if (action === "cam_pin") {
    const parsedId = parseChannelId(String(body?.id || ""));
    const site: CamSite =
      body?.site === "camsoda"
        ? "camsoda"
        : body?.site === "chaturbate"
          ? "chaturbate"
          : parsedId?.site || "chaturbate";
    const rawHandle = body?.handle || body?.model || body?.username || parsedId?.username || "";
    const username = normalizeUsername(rawHandle);
    const res = pinModel({
      site,
      username,
      displayName: String(body?.displayName || username),
      thumb: typeof body?.thumb === "string" ? body.thumb : undefined,
    });
    if (!res.ok) {
      return {
        status: 200,
        body: { toast: { text: res.error || "Could not pin model.", kind: "error" }, refresh: false },
      };
    }
    return {
      status: 200,
      body: {
        toast: {
          text: `Pinned ${res.model!.displayName} (${siteLabelFor(site)}) for Live TV.`,
          kind: "success",
        },
        refresh: true,
      },
    };
  }

  if (action === "cam_unpin") {
    const id = String(body?.id || "");
    const parsed = parseChannelId(id);
    unpinModel(id);
    const label = parsed ? `${parsed.username} (${siteLabelFor(parsed.site)})` : "model";
    return {
      status: 200,
      body: {
        toast: { text: `Removed ${label} from pinned Live TV channels.`, kind: "info" },
        refresh: true,
      },
    };
  }

  if (action === "cam_add_manual") {
    const vals = body?.values && typeof body.values === "object" ? body.values : body;
    const site: CamSite = vals?.site === "camsoda" ? "camsoda" : "chaturbate";
    const username = normalizeUsername(vals?.handle || vals?.model || vals?.username || "");
    const res = pinModel({ site, username, displayName: username });
    if (!res.ok) {
      return {
        status: 200,
        body: { toast: { text: res.error || "Enter a valid model username.", kind: "error" }, refresh: false },
      };
    }
    return {
      status: 200,
      body: {
        toast: {
          text: `Pinned ${res.model!.username} on ${siteLabelFor(site)}. Refresh Live TV lineup to tune.`,
          kind: "success",
        },
        refresh: true,
      },
    };
  }

  if (action === "cam_refresh") {
    const res = listLiveRooms(settings, {
      site: "all",
      limit: Math.max(60, settings.camTopLimit || 30),
      forceRefresh: true,
      timeoutMs: 8000,
    });
    const cbCount = res.siteCounts.chaturbate;
    const csCount = res.siteCounts.camsoda;
    const msg =
      res.warnings.length > 0 && res.rooms.length === 0
        ? `Refresh failed: ${res.warnings.join("; ")}`
        : `Refreshed live directory (Chaturbate: ${cbCount}, CamSoda: ${csCount}).`;
    return {
      status: 200,
      body: {
        toast: { text: msg, kind: res.rooms.length > 0 ? "success" : "error" },
        refresh: true,
      },
    };
  }

  if (action === "cam_test_stream") {
    const id = String(body?.id || "");
    const displayName = String(body?.displayName || id);
    const resolved = resolveLiveStream(id, 4000);
    if (!resolved) {
      return {
        status: 200,
        body: { toast: { text: "Invalid channel identifier.", kind: "error" }, refresh: false },
      };
    }
    if (resolved.url) {
      let host = "";
      try {
        const m = resolved.url.match(/^https?:\/\/([^/]+)/i);
        host = m ? m[1] : "";
      } catch {
        host = "";
      }
      return {
        status: 200,
        body: {
          toast: {
            text: `${displayName} is live and playable (HLS via ${host || siteLabelFor(resolved.site)}).`,
            kind: "success",
          },
          refresh: false,
        },
      };
    }
    return {
      status: 200,
      body: {
        toast: {
          text: `${displayName} is not currently streaming publicly (${resolved.roomStatus}).`,
          kind: "info",
        },
        refresh: false,
      },
    };
  }

  return null;
}
