/** Reports are built in the browser, with the same columns as the backend's CSV. */
import type { Report, ReportCreateRequest } from "@/hooks/useReportManagement";
import type { Alert } from "@/lib/api/alertsApi";
import { ReportStatus } from "@/types/enums";
import { DemoError } from "./errors";
import { paginate } from "./paginate";
import { currentDemoUser } from "./users";

const DAY = 86_400_000;

const newReport = (id: number, parameters: ReportCreateRequest): Report => ({
  id,
  title: parameters.title,
  status: ReportStatus.READY,
  parameters,
  file_path: `report_${id}.csv`,
  owner: currentDemoUser,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
});

let reports: Report[] = [
  newReport(1, {
    title: "Weekly alert summary",
    start_date: new Date(Date.now() - 7 * DAY).toISOString(),
    end_date: new Date().toISOString(),
  }),
];
let nextId = 2;

function alertsFor(alerts: Alert[], p: ReportCreateRequest) {
  const search = p.search?.toLowerCase();
  return alerts.filter((a) => {
    const at = Date.parse(a.flow_timestamp);
    return (
      at >= Date.parse(p.start_date) &&
      at <= Date.parse(p.end_date) &&
      (!p.severity || a.severity === p.severity) &&
      (!p.status || a.status === p.status) &&
      (!search || a.title.toLowerCase().includes(search))
    );
  });
}

export function listReports(_alerts: Alert[], params: Record<string, string>) {
  const search = params.search?.toLowerCase();
  const direction = params.sort_direction === "asc" ? 1 : -1;
  const matches = reports
    .filter(
      (r) =>
        (!search || r.title.toLowerCase().includes(search)) &&
        (!params.status || r.status === params.status),
    )
    .sort((a, b) => (a.id - b.id) * direction);
  return paginate(matches, Number(params.page) || 1, Number(params.size) || 10);
}

export function createReport(parameters: ReportCreateRequest) {
  const start = Date.parse(parameters.start_date);
  const end = Date.parse(parameters.end_date);
  if (end <= start) {
    throw new DemoError(400, "End date must be after start date");
  }
  if (end - start > 30 * DAY) {
    throw new DemoError(400, "Date range cannot exceed 30 days");
  }
  const report = newReport(nextId++, parameters);
  reports = [...reports, report];
  return report;
}

export function deleteReport(id: number) {
  reports = reports.filter((r) => r.id !== id);
  return null;
}

export function downloadReport(alerts: Alert[], id: number) {
  const report = reports.find((r) => r.id === id);
  if (!report) throw new DemoError(404, "Report not found");

  const header = [
    "ID",
    "Title",
    "Severity",
    "Status",
    "Category",
    "Flow Timestamp",
    "Source IP",
    "Dest IP",
    "Dest Port",
    "Assigned To",
  ];
  const rows = alertsFor(alerts, report.parameters).map((a) => [
    a.id,
    a.title,
    a.severity,
    a.status,
    a.category,
    a.flow_timestamp,
    a.src_ip,
    a.dst_ip,
    a.dst_port,
    a.assigned_user?.username ?? "",
  ]);
  return [header, ...rows]
    .map((row) =>
      row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(","),
    )
    .join("\n");
}
