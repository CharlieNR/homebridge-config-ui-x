import type { HomebridgeStatusMatterUpdate } from '../../core/matter/matter.interfaces.js'

export enum HomebridgeStatus {
  OK = 'ok',
  PENDING = 'pending',
  DOWN = 'down',
}

export interface HomebridgeStatusUpdate {
  status: HomebridgeStatus
  paired?: null | boolean
  setupUri?: null | string
  name?: string
  username?: string
  pin?: string
  matter?: HomebridgeStatusMatterUpdate
}

export interface HomebridgeStatusHapUpdate {
  enabled: boolean
}

export interface HomebridgeStatsResponse {
  consolePort: number
  port: number
  pin: string
  setupUri: string
  paired: boolean
  packageVersion: string
  status: HomebridgeStatus
  hap?: HomebridgeStatusHapUpdate
  matter?: HomebridgeStatusMatterUpdate
}

/**
 * Dashboards
 *
 * The "default" dashboard is the one in `.uix-dashboard.json` (a plain list of widgets, as before), so an older UI
 * still reads it after a downgrade. The other dashboards, and which user sees which, live in
 * `.uix-dashboard-profiles.json`. A user with no assignment, or one whose dashboard was deleted, sees the default.
 */
export const DEFAULT_DASHBOARD_ID = 'default'

/** The kiosk URL of the default dashboard: `/kiosk/default` */
export const DEFAULT_DASHBOARD_SLUG = 'default'

/** What a kiosk URL part may hold: lower-case letters, digits and single hyphens */
export const RE_DASHBOARD_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export type DashboardLayout = Record<string, unknown>[]

export interface DashboardProfile {
  id: string
  name: string
  /**
   * The dashboard's part of its kiosk URL (`/kiosk/<slug>`). Set once when it is created, so renaming a dashboard
   * does not break the screens already pointed at it.
   */
  slug: string
  layout: DashboardLayout
}

export interface DashboardProfilesFile {
  dashboards: DashboardProfile[]
  /** username → dashboard id */
  assignments: Record<string, string>
  /** username → the other dashboards that user may open as a kiosk screen, besides their own */
  kioskAccess: Record<string, string[]>
}

/** One dashboard with its widgets, as a page shows it */
export interface DashboardView {
  id: string
  name: string
  slug: string
  layout: DashboardLayout
}

export interface DashboardSummary {
  id: string
  name: string
  slug: string
  widgets: number
}

export interface DashboardsOverview {
  defaultId: string
  dashboards: DashboardSummary[]
  assignments: Record<string, string>
  kioskAccess: Record<string, string[]>
}
