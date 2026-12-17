/**
 * Dashboards an admin can create and assign to users. Mirrors `src/modules/status/status.interfaces.ts`.
 *
 * The default dashboard has no name of its own (the page shows a translated "Default"): it is the one every user
 * without an assignment sees.
 */
export const DEFAULT_DASHBOARD_ID = 'default'

export interface DashboardRef {
  id: string
  name: string
  /** The dashboard's part of its kiosk URL, `/kiosk/<slug>` */
  slug?: string
}

export interface DashboardSummary extends DashboardRef {
  slug: string
  widgets: number
}

export interface DashboardsOverview {
  defaultId: string
  dashboards: DashboardSummary[]
  /** username → dashboard id; a user who is not listed sees the default dashboard */
  assignments: Record<string, string>
  /** username → the other dashboards that user may open as a kiosk screen */
  kioskAccess: Record<string, string[]>
}

/** The kiosk URL path of a dashboard */
export function kioskPath(slug: string | undefined): string {
  return slug
    ? `/kiosk/${slug}`
    : '/kiosk'
}
