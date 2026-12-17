import { describe, expect, it } from 'vitest'

import { prepareDashboardWidgets } from '@/app/modules/status/dashboard-widgets'

/**
 * The widget rules shared by the status page and kiosk screens: a saved dashboard can hold widgets a user or an
 * install cannot use, and widgets saved under their old names.
 */
describe('prepareDashboardWidgets', () => {
  const everything = { isAdmin: true, matterSupported: true, accessoriesEnabled: true }
  const item = (component: string) => ({
    component,
    x: 0,
    y: 0,
    cols: 1,
    rows: 1,
  })

  it('keeps every known widget for an admin on a full install', () => {
    const { widgets, migrated } = prepareDashboardWidgets([
      item('TerminalWidgetComponent'),
      item('ClockWidgetComponent'),
    ], everything)
    expect(widgets.map(w => w.component)).toEqual(['TerminalWidgetComponent', 'ClockWidgetComponent'])
    expect(migrated).toBe(false)
  })

  it('renames widgets saved under their old names and says so', () => {
    const { widgets, migrated } = prepareDashboardWidgets([
      item('HomebridgeStatusWidgetComponent'),
      item('ChildBridgeWidgetComponent'),
    ], everything)
    expect(widgets.map(w => w.component)).toEqual(['UpdateInfoWidgetComponent', 'BridgesWidgetComponent'])
    expect(migrated).toBe(true)
  })

  it.each([
    [
      'the terminal for a non-admin',
      'TerminalWidgetComponent',
      { isAdmin: false },
    ],
    [
      'the matter code without matter',
      'MatterQrcodeWidgetComponent',
      { matterSupported: false },
    ],
    [
      'the accessories widget with accessory control off',
      'AccessoriesWidgetComponent',
      { accessoriesEnabled: false },
    ],
    ['a widget this version does not know', 'MadeUpWidgetComponent', {}],
  ])('leaves out %s', (_label, component, override) => {
    const { widgets } = prepareDashboardWidgets([
      item(component),
      item('ClockWidgetComponent'),
    ], {
      ...everything,
      ...override,
    })
    expect(widgets.map(w => w.component)).toEqual(['ClockWidgetComponent'])
  })
})
