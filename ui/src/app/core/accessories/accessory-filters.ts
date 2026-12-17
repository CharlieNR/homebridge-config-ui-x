import type { ServiceTypeX } from '@/app/core/accessories/accessories.interfaces'

import { isNotResponding } from '@/app/core/accessories/not-responding'

/**
 * Filters and bulk changes for the accessories page, kept free of Angular so they can be tested on plain data.
 */

export const ACCESSORY_CATEGORIES = [
  'lights',
  'switches',
  'climate',
  'sensors',
  'security',
  'covers',
  'media',
  'other',
] as const

export type AccessoryCategory = typeof ACCESSORY_CATEGORIES[number]

export const ACCESSORY_STATUS_FILTERS = [
  'on',
  'off',
  'not_responding',
  'low_battery',
] as const

export type AccessoryStatusFilter = typeof ACCESSORY_STATUS_FILTERS[number]

export interface AccessoryRoom { name: string, isDefault?: boolean, services: ServiceTypeX[] }

/**
 * The category of every type a tile can show, HAP and Matter alike (see accessory-tile.component.html). A type that
 * is not here is "other".
 */
const CATEGORY_BY_TYPE: Record<string, AccessoryCategory> = {
  // Lights
  Lightbulb: 'lights',
  OnOffLight: 'lights',
  DimmableLight: 'lights',
  ColorTemperatureLight: 'lights',
  ExtendedColorLight: 'lights',
  // Switches and outlets
  Switch: 'switches',
  Outlet: 'switches',
  OnOffPlugInUnit: 'switches',
  OnOffLightSwitch: 'switches',
  StatelessProgrammableSwitch: 'switches',
  GenericSwitch: 'switches',
  // Heating, cooling and air
  Thermostat: 'climate',
  HeaterCooler: 'climate',
  Heater: 'climate',
  Cooler: 'climate',
  RoomAirConditioner: 'climate',
  Fan: 'climate',
  Fanv2: 'climate',
  AirPurifier: 'climate',
  HumidifierDehumidifier: 'climate',
  Humidifier: 'climate',
  Dehumidifier: 'climate',
  FilterMaintenance: 'climate',
  // Sensors
  TemperatureSensor: 'sensors',
  HumiditySensor: 'sensors',
  LightSensor: 'sensors',
  MotionSensor: 'sensors',
  OccupancySensor: 'sensors',
  ContactSensor: 'sensors',
  AirQualitySensor: 'sensors',
  LeakSensor: 'sensors',
  WaterLeakDetector: 'sensors',
  SmokeSensor: 'sensors',
  CarbonMonoxideSensor: 'sensors',
  CarbonDioxideSensor: 'sensors',
  SmokeCoAlarm: 'sensors',
  Battery: 'sensors',
  BatteryService: 'sensors',
  // Locks, alarms and cameras
  LockMechanism: 'security',
  DoorLock: 'security',
  SecuritySystem: 'security',
  GarageDoorOpener: 'security',
  Doorbell: 'security',
  CameraRTPStreamManagement: 'security',
  AccessCode: 'security',
  // Blinds, doors and windows
  WindowCovering: 'covers',
  Window: 'covers',
  Door: 'covers',
  // TV and audio
  Television: 'media',
  Speaker: 'media',
  SmartSpeaker: 'media',
  Microphone: 'media',
}

/** The type a tile is drawn as: the user's own choice first, then Matter's device type, then HAP's */
export function accessoryType(service: ServiceTypeX): string {
  return service.customType
    || (service.protocol === 'matter'
      ? service.deviceType
      : (service.type || service.deviceType))
    || ''
}

export function accessoryCategory(service: ServiceTypeX): AccessoryCategory {
  return CATEGORY_BY_TYPE[accessoryType(service)] ?? 'other'
}

/** The name a tile shows */
export function accessoryDisplayName(service: ServiceTypeX): string {
  return service.customName || service.serviceName || service.displayName || ''
}

/**
 * Whether an accessory is on, off, or neither (a sensor has no on or off)
 */
export function accessoryPowerState(service: ServiceTypeX): 'on' | 'off' | undefined {
  if (service.protocol === 'matter') {
    const onOff = (service.clusters as Record<string, any> | undefined)?.onOff?.onOff
    return typeof onOff === 'boolean'
      ? (onOff ? 'on' : 'off')
      : undefined
  }
  const values = service.values as Record<string, unknown> | undefined
  if (!values) {
    return undefined
  }
  if ('On' in values && values.On !== undefined && values.On !== null) {
    return values.On ? 'on' : 'off'
  }
  if ('Active' in values && values.Active !== undefined && values.Active !== null) {
    return Number(values.Active) === 1
      ? 'on'
      : 'off'
  }
  return undefined
}

export interface AccessoryFilterState {
  /** Words to look for; every word must match somewhere */
  text: string
  /** Empty means every category */
  categories: readonly AccessoryCategory[]
  /** Empty means every room */
  rooms: readonly string[]
  /** Empty means any status; otherwise an accessory matching any one of them */
  statuses: readonly AccessoryStatusFilter[]
}

export const NO_ACCESSORY_FILTERS: AccessoryFilterState = {
  text: '',
  categories: [],
  rooms: [],
  statuses: [],
}

export function hasAccessoryFilters(filters: AccessoryFilterState): boolean {
  return !!filters.text.trim()
    || filters.categories.length > 0
    || filters.rooms.length > 0
    || filters.statuses.length > 0
}

export interface AccessoryFilterContext {
  roomName: string
  bridgeName?: string
  lowBatteryIds: ReadonlySet<string>
}

/**
 * Whether one accessory passes the search, type, room and status filters
 */
export function matchesAccessoryFilters(service: ServiceTypeX, filters: AccessoryFilterState, context: AccessoryFilterContext): boolean {
  if (filters.rooms.length && !filters.rooms.includes(context.roomName)) {
    return false
  }

  if (filters.categories.length && !filters.categories.includes(accessoryCategory(service))) {
    return false
  }

  if (filters.statuses.length) {
    const power = accessoryPowerState(service)
    const matches = filters.statuses.some((status) => {
      switch (status) {
        case 'on':
        case 'off':
          return power === status
        case 'not_responding':
          return isNotResponding(service)
        case 'low_battery':
          return !!service.uniqueId && context.lowBatteryIds.has(service.uniqueId)
        default:
          return false
      }
    })
    if (!matches) {
      return false
    }
  }

  const words = filters.text.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length) {
    const info = (service.accessoryInformation ?? {}) as Record<string, unknown>
    const haystack = [
      accessoryDisplayName(service),
      service.serviceName,
      service.humanType,
      accessoryType(service),
      info.Name,
      info.Manufacturer,
      info.Model,
      context.roomName,
      context.bridgeName,
    ]
      .filter(value => typeof value === 'string' && value)
      .join(' ')
      .toLowerCase()
    if (!words.every(word => haystack.includes(word))) {
      return false
    }
  }

  return true
}

/**
 * Move accessories into one room, at its end, in the order they had on the page. Rooms are new objects where they
 * change, so the page's signals see it.
 */
export function moveServicesToRoom(rooms: AccessoryRoom[], ids: ReadonlySet<string>, targetRoom: string): AccessoryRoom[] {
  if (!rooms.some(room => room.name === targetRoom)) {
    return rooms
  }
  const moving = rooms
    .filter(room => room.name !== targetRoom)
    .flatMap(room => room.services.filter(service => ids.has(service.uniqueId!)))
  if (!moving.length) {
    return rooms
  }
  return rooms.map((room) => {
    if (room.name === targetRoom) {
      return {
        ...room,
        services: [
          ...room.services,
          ...moving,
        ],
      }
    }
    return room.services.some(service => ids.has(service.uniqueId!))
      ? {
          ...room,
          services: room.services.filter(service => !ids.has(service.uniqueId!)),
        }
      : room
  })
}

export type AccessorySortOrder = 'name' | 'type'

/**
 * Sort one room's accessories by name, or by category and then name
 */
export function sortRoom(rooms: AccessoryRoom[], roomName: string, order: AccessorySortOrder): AccessoryRoom[] {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
  const byName = (a: ServiceTypeX, b: ServiceTypeX) => collator.compare(accessoryDisplayName(a), accessoryDisplayName(b))
  const compare = order === 'name'
    ? byName
    : (a: ServiceTypeX, b: ServiceTypeX) =>
        ACCESSORY_CATEGORIES.indexOf(accessoryCategory(a)) - ACCESSORY_CATEGORIES.indexOf(accessoryCategory(b)) || byName(a, b)
  return rooms.map(room => room.name === roomName
    ? {
        ...room,
        services: room.services.toSorted(compare),
      }
    : room)
}
