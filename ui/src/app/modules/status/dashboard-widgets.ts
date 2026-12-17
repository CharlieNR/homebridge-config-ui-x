import { GridsterItemConfig } from 'angular-gridster2'

import { AVAILABLE_WIDGETS } from '@/app/modules/status/widgets/widgets.component'

export interface DashboardWidgetContext {
  isAdmin: boolean
  matterSupported: boolean
  accessoriesEnabled: boolean
}

/**
 * The widgets of a saved dashboard that this user can be shown, shared by the status page and kiosk screens.
 *
 * Renames widgets saved under their old names, and leaves out the ones this user or this install cannot use: the
 * terminal for a non-admin, the Matter code without Matter, the accessories widget with accessory control off, and
 * anything this version does not know. `migrated` is true when a rename happened, so an admin's page can save it.
 */
export function prepareDashboardWidgets(layout: GridsterItemConfig[], context: DashboardWidgetContext): {
  widgets: GridsterItemConfig[]
  migrated: boolean
} {
  let migrated = false
  const widgets = layout
    .map((item) => {
      // Renamed between v4.68.0 and v4.69.0
      if (item.component === 'HomebridgeStatusWidgetComponent') {
        item.component = 'UpdateInfoWidgetComponent'
        migrated = true
      } else if (item.component === 'ChildBridgeWidgetComponent') {
        item.component = 'BridgesWidgetComponent'
        migrated = true
      }
      return item
    })
    .filter((item) => {
      if (item.component === 'TerminalWidgetComponent' && !context.isAdmin) {
        return false
      }
      if (item.component === 'MatterQrcodeWidgetComponent' && !context.matterSupported) {
        return false
      }
      if (item.component === 'AccessoriesWidgetComponent' && !context.accessoriesEnabled) {
        return false
      }
      return AVAILABLE_WIDGETS.includes(item.component)
    })
  return { widgets, migrated }
}
