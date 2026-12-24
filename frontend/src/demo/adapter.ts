/**
 * Answers the dashboard's API calls from saved data, for the static demo.
 * Changes are held in memory and are lost when the page is reloaded.
 */
import {
  AxiosError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";

import type { Alert, AlertListParams } from "@/lib/api/alertsApi";
import alertFixtures from "./fixtures/alerts.json";
import analysisFixtures from "./fixtures/analyses.json";
import robustness from "./fixtures/robustness.json";
import { DemoError } from "./errors";
import { paginate } from "./paginate";
import {
  createReport,
  deleteReport,
  downloadReport,
  listReports,
} from "./reports";
import { currentDemoUser, demoRoles, demoUsers } from "./users";

interface Analysis {
  features: Record<string, unknown>;
  prediction: Record<string, unknown>;
  explanation: { base_value: number; contributions: unknown[] };
  robustness: Record<string, unknown>;
}

const SEVERITY_RANK = { low: 0, medium: 1, high: 2, critical: 3 };

// Re-date the recorded alerts so that the newest happened a few minutes ago,
// shortening any longer pause between capture sessions to one day
const recorded = alertFixtures as unknown as Alert[];
const DAY = 86_400_000;
const times = recorded
  .map((a) => Date.parse(a.flow_timestamp))
  .sort((a, b) => b - a);
const offsets = new Map<number, number>();
let offset = Date.now() - 3 * 60_000 - times[0];
times.forEach((time, i) => {
  if (i > 0) offset += Math.max(times[i - 1] - time - DAY, 0);
  offsets.set(time, offset);
});

const assignee = (id: number) => {
  const user = demoUsers.find((u) => u.id === id);
  return user
    ? {
        id: user.id,
        email: user.email,
        username: user.username,
        first_name: user.first_name,
        last_name: user.last_name,
        department: user.department,
        job_title: user.job_title,
      }
    : null;
};

const alerts: Alert[] = recorded.map((alert) => {
  const owner = alert.status === "active" ? null : 2;
  const moved = offsets.get(Date.parse(alert.flow_timestamp)) ?? 0;
  const shift = (value: string) =>
    new Date(Date.parse(value) + moved).toISOString();
  const flow_timestamp = shift(alert.flow_timestamp);
  return {
    ...alert,
    flow_timestamp,
    created_at: shift(alert.created_at),
    updated_at: shift(alert.updated_at),
    model_output: { ...alert.model_output, timestamp: flow_timestamp },
    assigned_to_id: owner,
    assigned_user: owner ? assignee(owner) : null,
  };
});

let liveCleared = false;

const canonical = (features: Record<string, unknown>) =>
  JSON.stringify(
    Object.keys(features)
      .sort()
      .map((key) => [key, features[key]]),
  );

const analyses = new Map(
  (analysisFixtures as unknown as Analysis[]).map((a) => [
    canonical(a.features),
    a,
  ]),
);

const disabled = () =>
  new DemoError(403, "This action is disabled in the demo.");

function inRange(alert: Alert, start?: string, end?: string) {
  const at = Date.parse(alert.flow_timestamp);
  return (!start || at >= Date.parse(start)) && (!end || at <= Date.parse(end));
}

function listAlerts(params: AlertListParams) {
  const search = params.search?.toLowerCase();
  const direction = params.sort_direction === "asc" ? 1 : -1;
  const rank = (alert: Alert) => {
    if (params.sort_by === "severity") return SEVERITY_RANK[alert.severity];
    if (params.sort_by === "status") return alert.status;
    return Date.parse(alert.flow_timestamp);
  };

  const matches = alerts
    .filter(
      (a) =>
        inRange(a, params.start_date, params.end_date) &&
        (!params.severity || a.severity === params.severity) &&
        (!params.status || a.status === params.status) &&
        (!search ||
          [a.title, a.category, a.src_ip, a.dst_ip].some((value) =>
            value?.toLowerCase().includes(search),
          )),
    )
    .sort((a, b) => (rank(a) > rank(b) ? 1 : -1) * direction);

  return paginate(matches, Number(params.page) || 1, Number(params.size) || 50);
}

function countBy(items: Alert[], key: (alert: Alert) => string) {
  const counts: Record<string, number> = {};
  for (const item of items) {
    counts[key(item)] = (counts[key(item)] ?? 0) + 1;
  }
  return counts;
}

function summarise(params: AlertListParams) {
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const matches = alerts.filter((a) =>
    inRange(a, params.start_date ?? weekAgo, params.end_date),
  );
  const perDay = countBy(matches, (a) => a.flow_timestamp.slice(0, 10));

  return {
    total_alerts: matches.length,
    by_status: countBy(matches, (a) => a.status),
    by_severity: countBy(matches, (a) => a.severity),
    by_category: Object.entries(countBy(matches, (a) => a.category))
      .map(([category, count]) => ({ category, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10),
    time_series: Object.entries(perDay)
      .sort()
      .map(([day, count]) => ({ timestamp: `${day}T00:00:00Z`, count })),
  };
}

function listUsers(params: Record<string, string>) {
  const search = params.search?.toLowerCase();
  const matches = demoUsers.filter(
    (u) =>
      (!search ||
        [u.username, u.email, u.first_name, u.last_name].some((value) =>
          value.toLowerCase().includes(search),
        )) &&
      (!params.role || u.roles.some((r) => r.name === params.role)) &&
      (params.is_active === undefined ||
        String(u.is_active) === String(params.is_active)) &&
      (params.email_verified === undefined ||
        String(u.email_verified) === String(params.email_verified)) &&
      (!params.created_after ||
        Date.parse(u.created_at) >= Date.parse(params.created_after)),
  );
  return paginate(matches, Number(params.page) || 1, Number(params.size) || 50);
}

function findById<T extends { id: number }>(items: T[], id: string) {
  const item = items.find((i) => i.id === Number(id));
  if (!item) throw new DemoError(404, "Not found");
  return item;
}

function findAlert(id: string) {
  const alert = alerts.find((a) => a.id === Number(id));
  if (!alert) throw new DemoError(404, "Alert not found");
  return alert;
}

function updateAlert(
  id: string,
  action: string,
  body: Record<string, unknown>,
) {
  const alert = findAlert(id);
  const owner = alert.assigned_to_id ?? currentDemoUser.id;

  if (action === "assign") {
    alert.assigned_to_id = Number(body.user_id);
    alert.status = "investigating";
  } else {
    alert.assigned_to_id = owner;
    alert.status = action === "resolve" ? "resolved" : "acknowledged";
    if (action === "resolve" && body.notes) {
      alert.description = `${alert.description ?? ""}\n\nResolved: ${body.notes}`;
    }
  }
  alert.assigned_user = assignee(alert.assigned_to_id);
  alert.updated_at = new Date().toISOString();
  return { ...alert };
}

function analyse(features: Record<string, unknown>) {
  const analysis = analyses.get(canonical(features));
  if (!analysis) {
    throw new DemoError(
      400,
      "The demo can only analyse the example flows and flows from alerts. Live analysis needs the backend.",
    );
  }
  return analysis;
}

function robustnessReport() {
  const metrics = [
    ["Baseline (on Normal Data)", robustness.baseline_normal],
    ["Baseline (on FGSM Attack)", robustness.baseline_adversarial],
    ["Robust Model (on Normal Data)", robustness.robust_normal],
    ["Robust Model (on FGSM Attack)", robustness.robust_adversarial],
  ].map(([model, accuracy]) => ({ model, accuracy }));

  return {
    title: "Adversarial Robustness (FGSM, Epsilon 0.1)",
    baseline_model_accuracy_normal: robustness.baseline_normal,
    baseline_model_accuracy_adversarial: robustness.baseline_adversarial,
    robust_model_accuracy_normal: robustness.robust_normal,
    robust_model_accuracy_adversarial: robustness.robust_adversarial,
    metrics,
  };
}

function route(config: InternalAxiosRequestConfig): unknown {
  const method = (config.method ?? "get").toUpperCase();
  const url = new URL(config.url ?? "", "http://demo");
  const path = url.pathname.replace(/^\/api\/v1\//, "").replace(/\/$/, "");
  const params = {
    ...Object.fromEntries(url.searchParams),
    ...config.params,
  } as AlertListParams;
  const body =
    typeof config.data === "string"
      ? JSON.parse(config.data)
      : (config.data ?? {});
  const request = `${method} ${path}`;

  switch (request) {
    case "GET auth/users/me":
      return currentDemoUser;
    case "POST auth/login":
      return {
        access_token: "demo",
        refresh_token: "demo",
        token_type: "bearer",
        user: currentDemoUser,
      };
    case "GET nids/alerts":
      return listAlerts(params);
    case "GET nids/alerts/summary":
      return summarise(params);
    case "GET nids/live-events":
      if (liveCleared) return [];
      return [...alerts]
        .reverse()
        .slice(0, 50)
        .map((a) => ({ ...a.model_output, id: a.id, status: "success" }));
    case "DELETE nids/live-events":
      liveCleared = true;
      return null;
    case "POST nids/predict/full":
      return {
        ...analyse(body.features).prediction,
        timestamp: new Date().toISOString(),
        status: "success",
        id: null,
      };
    case "POST nids/explain/binary":
      return {
        status: "success",
        predicted_label: "Calculated by Frontend",
        ...analyse(body.features).explanation,
      };
    case "POST nids/run-robustness-demo":
      return analyse(body.features).robustness;
    case "GET nids/robustness-report":
      return robustnessReport();
    case "GET users":
      return listUsers(params as Record<string, string>);
    case "GET users/export":
      throw disabled();
    // The backend does not provide these yet, so the demo shows them empty
    case "GET users/pending":
      return paginate([], 1, 20);
    case "GET admin/audit-logs":
      return { logs: [], total: 0 };
    case "GET roles":
      return paginate(demoRoles, 1, 100);
    case "GET reports":
      return listReports(alerts, params as Record<string, string>);
    case "POST reports":
      return createReport(body);
  }

  const reportMatch = path.match(/^reports\/(\d+)(\/download)?$/);
  if (reportMatch) {
    const [, id, download] = reportMatch;
    if (method === "GET" && download) return downloadReport(alerts, Number(id));
    if (method === "DELETE") return deleteReport(Number(id));
  }

  if (method === "GET") {
    if (/^users\/\d+\/activity$/.test(path)) return { logs: [], total: 0 };
    const userMatch = path.match(/^users\/(\d+)$/);
    if (userMatch) return findById(demoUsers, userMatch[1]);
    const roleMatch = path.match(/^roles\/(\d+)$/);
    if (roleMatch) return findById(demoRoles, roleMatch[1]);
  }

  const alertMatch = path.match(
    /^nids\/alerts\/(\d+)(?:\/(assign|acknowledge|resolve))?$/,
  );
  if (alertMatch) {
    const [, id, action] = alertMatch;
    if (method === "GET") return { ...findAlert(id) };
    if (method === "PATCH" && action) return updateAlert(id, action, body);
  }

  if (method !== "GET") throw disabled();
  throw new DemoError(404, "Not available in the demo.");
}

export const demoAdapter: AxiosAdapter = async (config) => {
  const respond = (status: number, data: unknown): AxiosResponse => ({
    data,
    status,
    statusText: String(status),
    headers: {},
    config,
  });

  try {
    return respond(200, route(config));
  } catch (error) {
    if (!(error instanceof DemoError)) throw error;
    throw new AxiosError(
      error.message,
      AxiosError.ERR_BAD_REQUEST,
      config,
      null,
      respond(error.status, { detail: error.message }),
    );
  }
};
