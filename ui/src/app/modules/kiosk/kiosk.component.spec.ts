import type { FakeAuth, FakeIoNamespace, FakeSettings, FakeWs } from '@/testing'

import { NO_ERRORS_SCHEMA } from '@angular/core'
import { ComponentFixture, TestBed } from '@angular/core/testing'
import { ActivatedRoute, convertToParamMap, ParamMap, provideRouter, Router } from '@angular/router'
import { TranslatePipe } from '@ngx-translate/core'
import { BehaviorSubject } from 'rxjs'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { KIOSK_SESSION_CHECK_MS, KioskComponent } from '@/app/modules/kiosk/kiosk.component'
import { fakeWs, locationReload, makeAuth, makeSettings, toastrStub } from '@/testing'
import { provideFakes, provideTestTranslate } from '@/testing/providers'

/**
 * A kiosk screen: one dashboard, full screen, for a wall tablet.
 *
 * The page asks the server for the dashboard in its URL and shows whatever comes back read-only, with the same
 * widget rules as the status page. The server decides whether this user may open it; the page only has to tell a
 * refused dashboard apart from a failure, keep the session going while nobody touches the screen, and pick the
 * dashboard up again after a reconnect.
 */
describe('kioskComponent', () => {
  let fixture: ComponentFixture<KioskComponent>
  let ws: FakeWs
  let io: FakeIoNamespace
  let auth: FakeAuth
  let settings: FakeSettings
  let params: BehaviorSubject<ParamMap>

  const widget = (component: string, overrides: Record<string, any> = {}) => ({
    x: 0,
    y: 0,
    cols: 5,
    rows: 5,
    component,
    mobileOrder: 0,
    ...overrides,
  })

  async function settle() {
    for (let tick = 0; tick < 10; tick += 1) {
      await Promise.resolve()
    }
    fixture.detectChanges()
  }

  async function open(options: {
    slug?: string
    admin?: boolean
    response?: any
    connected?: boolean
  } = {}) {
    TestBed.resetTestingModule()
    ws = fakeWs()
    io = ws.namespace('status', { connected: options.connected ?? true })
    io.socket.respondTo('get-kiosk-dashboard', options.response ?? {
      id: 'hall-id',
      name: 'Hall',
      slug: 'hall',
      layout: [
        widget('ClockWidgetComponent'),
      ],
    })
    auth = makeAuth({
      user: { admin: options.admin ?? false },
    })
    settings = makeSettings({
      env: { enableAccessories: true, featureFlags: {} },
    })
    params = new BehaviorSubject(convertToParamMap(options.slug
      ? { slug: options.slug }
      : {}))

    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideTestTranslate(),
        provideFakes({
          ws,
          auth,
          settings,
          toastr: toastrStub(),
        }),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: params },
        },
      ],
    })
    // The grid is gridster's, and every widget has its own spec
    TestBed.overrideComponent(KioskComponent, {
      set: {
        imports: [TranslatePipe],
        schemas: [NO_ERRORS_SCHEMA],
      },
    })

    fixture = TestBed.createComponent(KioskComponent)
    fixture.detectChanges()
    await settle()
    return fixture.componentInstance
  }

  afterEach(() => {
    fixture?.destroy()
    vi.useRealTimers()
    locationReload.mockClear()
  })

  const kioskRequests = () => io.requests.filter(request => request.resource === 'get-kiosk-dashboard')

  it('asks for the dashboard in its url and shows it', async () => {
    const page = await open({ slug: 'hall' })

    expect(kioskRequests().map(request => request.payload)).toEqual([
      { slug: 'hall' },
    ])
    expect(page.state()).toBe('ready')
    expect(page.dashboardName()).toBe('Hall')
    expect(page.widgets().map(item => item.component)).toEqual(['ClockWidgetComponent'])
    expect(page.widgets()[0].draggable).toBe(false)
    expect(settings.setPageTitle).toHaveBeenCalledWith('Hall')
  })

  it('asks for the user\'s own dashboard at /kiosk', async () => {
    await open()
    expect(kioskRequests().map(request => request.payload)).toEqual([
      { slug: undefined },
    ])
  })

  it('names the default dashboard in the user\'s language', async () => {
    const page = await open({
      response: {
        id: 'default',
        name: '',
        slug: 'default',
        layout: [
          widget('ClockWidgetComponent'),
        ],
      },
    })
    expect(page.dashboardName()).toBe('status.dashboards.default_name')
  })

  it('leaves out the terminal for a user who is not an admin, as the status page does', async () => {
    const page = await open({
      response: {
        id: 'x',
        name: 'X',
        slug: 'x',
        layout: [
          widget('TerminalWidgetComponent'),
          widget('ClockWidgetComponent'),
        ],
      },
    })
    expect(page.widgets().map(item => item.component)).toEqual(['ClockWidgetComponent'])
  })

  it('says a dashboard it may not open is not available, rather than failing', async () => {
    const page = await open({
      slug: 'office',
      response: { error: 'Dashboard not found.' },
    })
    expect(page.state()).toBe('not-found')
    expect(fixture.nativeElement.textContent).toContain('kiosk.not_found_title')
  })

  it('shows a failure that is not a refusal as an error', async () => {
    const page = await open({
      response: { error: 'boom' },
    })
    expect(page.state()).toBe('error')
  })

  it('never saves a widget\'s own changes', async () => {
    const page = await open()
    page.widgets()[0].$saveWidgetsEvent.next(undefined)
    await settle()
    expect(io.requests.map(request => request.resource)).not.toContain('set-dashboard-layout')
  })

  it('loads the dashboard again on reconnect, so changes made meanwhile show', async () => {
    const page = await open({ slug: 'hall', connected: false })
    expect(kioskRequests()).toHaveLength(0)

    io.markConnected()
    await settle()
    io.socket.fire('disconnect')
    expect(page.connected()).toBe(false)
    io.markConnected()
    await settle()

    expect(kioskRequests()).toHaveLength(2)
    expect(page.connected()).toBe(true)
  })

  it('follows the url to another dashboard without being rebuilt', async () => {
    await open({ slug: 'hall' })
    params.next(convertToParamMap({ slug: 'kitchen' }))
    await settle()
    expect(kioskRequests().map(request => request.payload)).toEqual([
      { slug: 'hall' },
      { slug: 'kitchen' },
    ])
  })

  it('reloads after a ui update, so a screen left running does not keep old code', async () => {
    await open()
    io.socket.fire('homebridge-status', { packageVersion: '99.0.0' })
    expect(locationReload).toHaveBeenCalled()
  })

  it('keeps the session going while it runs, and stops when it is closed', async () => {
    vi.useFakeTimers()
    await open()
    vi.advanceTimersByTime(KIOSK_SESSION_CHECK_MS * 2)
    expect(auth.checkAndRefreshIfNeeded).toHaveBeenCalledTimes(2)

    fixture.destroy()
    vi.advanceTimersByTime(KIOSK_SESSION_CHECK_MS * 2)
    expect(auth.checkAndRefreshIfNeeded).toHaveBeenCalledTimes(2)
    expect(io.end).toHaveBeenCalled()
  })

  it('goes back to the status page when left', async () => {
    const page = await open()
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true)
    page.exitKiosk()
    expect(navigate).toHaveBeenCalledWith(['/'])
  })

  it('follows the browser going in and out of full screen', async () => {
    const page = await open()
    const element = Object.getOwnPropertyDescriptor(Document.prototype, 'fullscreenElement')
    let current: Element | null = document.body
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => current,
    })

    try {
      document.dispatchEvent(new Event('fullscreenchange'))
      expect(page.isFullscreen()).toBe(true)

      current = null
      document.dispatchEvent(new Event('fullscreenchange'))
      expect(page.isFullscreen()).toBe(false)
    } finally {
      delete (document as any).fullscreenElement
      if (element) {
        Object.defineProperty(Document.prototype, 'fullscreenElement', element)
      }
    }
  })
})
