import type { Permission, Role, User } from "@/types/auth";

// Invented accounts. No real user records are part of the demo.

const PERMISSION_NAMES = [
  "view_dashboard",
  "view_live_monitor",
  "view_alerts",
  "update_alert_status",
  "delete_alerts",
  "view_analytics",
  "export_data",
  "view_data_explorer",
  "access_raw_data",
  "view_models",
  "train_models",
  "deploy_models",
  "view_settings",
  "manage_users",
  "manage_roles",
  "system_configuration",
  "view_logs",
  "system_maintenance",
];

export const demoPermissions: Permission[] = PERMISSION_NAMES.map(
  (name, index) => ({
    id: index + 1,
    name,
    description: name.replace(/_/g, " "),
  }),
);

const role = (id: number, name: string, names: string[]): Role => ({
  id,
  name,
  description: `${name[0].toUpperCase()}${name.slice(1)} role`,
  permissions: demoPermissions.filter((p) => names.includes(p.name)),
});

const BASE = ["view_dashboard", "view_live_monitor", "view_alerts"];

export const demoRoles: Role[] = [
  role(1, "admin", PERMISSION_NAMES),
  role(2, "manager", [...BASE, "train_models", "view_settings", "view_logs"]),
  role(3, "analyst", [
    ...BASE,
    "update_alert_status",
    "view_analytics",
    "export_data",
    "view_data_explorer",
    "access_raw_data",
    "view_models",
  ]),
  role(4, "viewer", BASE),
];

const JOINED = "2025-11-01T09:00:00Z";

const user = (
  id: number,
  username: string,
  first_name: string,
  last_name: string,
  roleName: string,
  job_title: string,
): User => ({
  id,
  email: `${username}@example.com`,
  username,
  first_name,
  last_name,
  phone: null,
  department: "Security Operations",
  job_title,
  timezone: "Africa/Nairobi",
  preferences: {
    dashboard: {
      default_view: "overview",
      refresh_interval: 300,
      theme: "system",
    },
    notifications: {
      email: true,
      browser: true,
      critical_alerts: true,
      high_priority: true,
      medium_priority: false,
    },
    privacy: { show_online_status: true, share_analytics: false },
  },
  roles: demoRoles.filter((r) => r.name === roleName),
  mfa_enabled: false,
  mfa_configured_at: "",
  mfa_method: "totp",
  profile_completed: true,
  last_profile_update: null,
  email_verified: true,
  email_verified_at: JOINED,
  phone_verified: false,
  phone_verified_at: null,
  created_at: JOINED,
  last_login: new Date().toISOString(),
  is_active: true,
});

export const demoUsers: User[] = [
  user(1, "demo", "Demo", "Visitor", "admin", "Security Analyst"),
  user(2, "analyst", "Amina", "Otieno", "analyst", "SOC Analyst"),
  user(3, "manager", "Brian", "Kamau", "manager", "Security Manager"),
  user(4, "viewer", "Carol", "Wanjiru", "viewer", "Auditor"),
];

export const currentDemoUser = demoUsers[0];
