import { describe, expect, it } from 'vitest'

import {
  accessoryCategory,
  accessoryDisplayName,
  accessoryPowerState,
  hasAccessoryFilters,
  matchesAccessoryFilters,
  moveServicesToRoom,
  NO_ACCESSORY_FILTERS,
  sortRoom,
} from '@/app/core/accessories/accessory-filters'

/**
 * The search, type, room and status filters on the accessories page, and the bulk moves and sorts, which work on
 * plain room data so they are tested here without the page.
 */
describe('accessory filters', () => {
  function svc(overrides: Record<string, any> = {}): any {
    return {
      uniqueId: 'id-1',
      type: 'Switch',
      humanType: 'Switch',
      serviceName: 'Desk Switch',
      values: {},
      accessoryInformation: { Manufacturer: 'Acme', Model: 'S-100' },
      ...overrides,
    }
  }

  const context = {
    roomName: 'Office',
    bridgeName: 'Hue Bridge',
    lowBatteryIds: new Set<string>(),
  }

  describe('the type of an accessory', () => {
    it('groups HAP types', () => {
      expect(accessoryCategory(svc({ type: 'Lightbulb' }))).toBe('lights')
      expect(accessoryCategory(svc({ type: 'Outlet' }))).toBe('switches')
      expect(accessoryCategory(svc({ type: 'Thermostat' }))).toBe('climate')
      expect(accessoryCategory(svc({ type: 'MotionSensor' }))).toBe('sensors')
      expect(accessoryCategory(svc({ type: 'LockMechanism' }))).toBe('security')
      expect(accessoryCategory(svc({ type: 'WindowCovering' }))).toBe('covers')
      expect(accessoryCategory(svc({ type: 'Television' }))).toBe('media')
    })

    it('groups Matter device types', () => {
      expect(accessoryCategory(svc({ protocol: 'matter', type: 'x', deviceType: 'DimmableLight' }))).toBe('lights')
      expect(accessoryCategory(svc({ protocol: 'matter', type: 'x', deviceType: 'DoorLock' }))).toBe('security')
    })

    it('follows a type the user chose for the tile', () => {
      expect(accessoryCategory(svc({ type: 'Switch', customType: 'Lightbulb' }))).toBe('lights')
    })

    it('puts anything it does not know under other', () => {
      expect(accessoryCategory(svc({ type: 'SomethingNew' }))).toBe('other')
    })
  })

  describe('the name', () => {
    it('prefers the user\'s own name', () => {
      expect(accessoryDisplayName(svc({ customName: 'Lamp' }))).toBe('Lamp')
      expect(accessoryDisplayName(svc())).toBe('Desk Switch')
    })
  })

  describe('on or off', () => {
    it('reads On', () => {
      expect(accessoryPowerState(svc({
        values: { On: true },
      }))).toBe('on')
      expect(accessoryPowerState(svc({
        values: { On: 0 },
      }))).toBe('off')
    })

    it('reads Active, for fans, purifiers and TVs', () => {
      expect(accessoryPowerState(svc({
        values: { Active: 1 },
      }))).toBe('on')
      expect(accessoryPowerState(svc({
        values: { Active: 0 },
      }))).toBe('off')
    })

    it('reads a Matter on-off cluster', () => {
      expect(accessoryPowerState(svc({
        protocol: 'matter',
        clusters: {
          onOff: { onOff: true },
        },
      }))).toBe('on')
      expect(accessoryPowerState(svc({ protocol: 'matter', clusters: {} }))).toBeUndefined()
    })

    it('is neither for a sensor', () => {
      expect(accessoryPowerState(svc({
        values: { CurrentTemperature: 21 },
      }))).toBeUndefined()
      expect(accessoryPowerState(svc({ values: undefined }))).toBeUndefined()
    })
  })

  describe('matching', () => {
    it('knows when no filter is set', () => {
      expect(hasAccessoryFilters(NO_ACCESSORY_FILTERS)).toBe(false)
      expect(hasAccessoryFilters({ ...NO_ACCESSORY_FILTERS, text: '   ' })).toBe(false)
      expect(hasAccessoryFilters({
        ...NO_ACCESSORY_FILTERS,
        rooms: ['Office'],
      })).toBe(true)
    })

    it('searches the manufacturer, model and bridge too', () => {
      const filters = (text: string) => ({ ...NO_ACCESSORY_FILTERS, text })

      expect(matchesAccessoryFilters(svc(), filters('acme'), context)).toBe(true)
      expect(matchesAccessoryFilters(svc(), filters('s-100'), context)).toBe(true)
      expect(matchesAccessoryFilters(svc(), filters('hue'), context)).toBe(true)
      expect(matchesAccessoryFilters(svc(), filters('office desk'), context)).toBe(true)
      expect(matchesAccessoryFilters(svc(), filters('office lamp'), context)).toBe(false)
    })

    it('needs every kind of filter set to match', () => {
      const lamp = svc({
        type: 'Lightbulb',
        values: { On: true },
      })

      expect(matchesAccessoryFilters(lamp, {
        ...NO_ACCESSORY_FILTERS,
        categories: ['lights'],
        statuses: ['on'],
      }, context)).toBe(true)
      expect(matchesAccessoryFilters(lamp, {
        ...NO_ACCESSORY_FILTERS,
        categories: ['lights'],
        statuses: ['off'],
      }, context)).toBe(false)
      expect(matchesAccessoryFilters(lamp, {
        ...NO_ACCESSORY_FILTERS,
        categories: ['lights'],
        rooms: ['Kitchen'],
      }, context)).toBe(false)
    })

    it('matches any one of several statuses', () => {
      const flat = svc({
        uniqueId: 'flat',
        values: { On: false },
      })
      const filters = {
        ...NO_ACCESSORY_FILTERS,
        statuses: ['on', 'low_battery'] as const,
      }

      expect(matchesAccessoryFilters(flat, filters as any, context)).toBe(false)
      expect(matchesAccessoryFilters(flat, filters as any, {
        ...context,
        lowBatteryIds: new Set(['flat']),
      })).toBe(true)
    })
  })

  describe('moving to a room', () => {
    const rooms = () => [
      {
        name: 'A',
        services: [
          svc({ uniqueId: '1' }),
          svc({ uniqueId: '2' }),
        ],
      },
      {
        name: 'B',
        services: [
          svc({ uniqueId: '3' }),
        ],
      },
      {
        name: 'C',
        services: [
          svc({ uniqueId: '4' }),
        ],
      },
    ]

    it('appends to the room in page order and takes them out of where they were', () => {
      const moved = moveServicesToRoom(rooms(), new Set(['4', '1']), 'B')

      expect(moved.map(room => room.services.map(service => service.uniqueId))).toEqual([
        ['2'],
        ['3', '1', '4'],
        [],
      ])
    })

    it('leaves alone what is already in the room', () => {
      const before = rooms()
      const moved = moveServicesToRoom(before, new Set(['3']), 'B')

      expect(moved).toBe(before)
    })

    it('leaves alone a room the move does not touch', () => {
      const before = rooms()
      const moved = moveServicesToRoom(before, new Set(['1']), 'B')

      expect(moved[2]).toBe(before[2])
    })

    it('does nothing for a room that does not exist', () => {
      const before = rooms()

      expect(moveServicesToRoom(before, new Set(['1']), 'Z')).toBe(before)
    })
  })

  describe('sorting a room', () => {
    it('does not change the original list', () => {
      const services = [
        svc({ uniqueId: 'b', serviceName: 'B' }),
        svc({ uniqueId: 'a', serviceName: 'A' }),
      ]
      const rooms = [
        { name: 'R', services },
      ]

      const sorted = sortRoom(rooms, 'R', 'name')

      expect(sorted[0].services.map(service => service.uniqueId)).toEqual(['a', 'b'])
      expect(services.map(service => service.uniqueId)).toEqual(['b', 'a'])
    })
  })
})
