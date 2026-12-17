import { ChangeDetectionStrategy, Component, DestroyRef, inject, OnDestroy, OnInit, signal } from '@angular/core'
import { takeUntilDestroyed } from '@angular/core/rxjs-interop'
import { ActivatedRoute, Router } from '@angular/router'
import { TranslatePipe, TranslateService } from '@ngx-translate/core'
import { Gridster, GridsterConfig, GridsterItem, GridsterItemConfig } from 'angular-gridster2'
import { Subject } from 'rxjs'

import { AuthService } from '@/app/core/auth/auth.service'
import { listenUntilDestroyed } from '@/app/core/communication/socket-listener'
import { IoNamespace, WsService } from '@/app/core/communication/ws.service'
import { HomebridgeStatusResponse } from '@/app/core/server.interfaces'
import { SettingsService } from '@/app/core/ui/settings.service'
import { prepareDashboardWidgets } from '@/app/modules/status/dashboard-widgets'
import { DEFAULT_DASHBOARD_ID } from '@/app/modules/status/dashboards.interfaces'
import { WidgetsComponent } from '@/app/modules/status/widgets/widgets.component'
import { Widget } from '@/app/modules/status/widgets/widgets.interfaces'

/** How often an unattended screen asks to keep its session going (only extends an inactivity-based timeout) */
export const KIOSK_SESSION_CHECK_MS = 60_000

interface WakeLockSentinelLike {
  released: boolean
  release: () => Promise<void>
}

/**
 * A kiosk screen: one dashboard, full screen, with no menus and nothing to edit.
 *
 * `/kiosk` shows the signed-in user's own dashboard and `/kiosk/<slug>` the dashboard with that slug, if an admin
 * let this user open it. Each wall tablet can point at a different dashboard while all of them sign in as the same
 * non-admin account. The screen keeps itself awake where the browser allows it, keeps its session going while the
 * session timeout is inactivity-based, reloads after a UI update, and picks the dashboard up again on reconnect.
 */
@Component({
  selector: 'app-kiosk',
  imports: [
    Gridster,
    GridsterItem,
    WidgetsComponent,
    TranslatePipe,
  ],
  standalone: true,
  templateUrl: './kiosk.component.html',
  styleUrl: './kiosk.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(document:visibilitychange)': 'onVisibilityChange()',
    '(document:fullscreenchange)': 'onFullscreenChange()',
  },
})
export class KioskComponent implements OnInit, OnDestroy {
  private destroyRef = inject(DestroyRef)
  private $auth = inject(AuthService)
  private $route = inject(ActivatedRoute)
  private $router = inject(Router)
  private $settings = inject(SettingsService)
  private $translate = inject(TranslateService)
  private $ws = inject(WsService)
  private io!: IoNamespace
  private wakeLock: WakeLockSentinelLike | null = null
  private sessionTimer?: ReturnType<typeof setInterval>
  // Widget saves (such as the accessories widget's own order) go nowhere: a kiosk screen changes nothing
  private readonly ignoredSaves = new Subject<void>()

  /** The kiosk URL part from the route (`/kiosk/:slug`); empty for `/kiosk` */
  private slug = ''

  public readonly state = signal<'loading' | 'ready' | 'not-found' | 'error'>('loading')
  public readonly connected = signal(false)
  public readonly dashboardName = signal('')
  public readonly widgets = signal<Widget[]>([])
  public readonly isFullscreen = signal(false)
  public readonly mobile = signal(window.innerWidth < 1024)
  public readonly options: GridsterConfig = {
    mobileBreakpoint: 1023,
    keepFixedHeightInMobile: false,
    draggable: { enabled: false },
    resizable: { enabled: false },
    gridType: 'verticalFixed',
    margin: 8,
    minCols: 20,
    maxCols: 20,
    minRows: 20,
    maxRows: 40,
    fixedColWidth: 36,
    fixedRowHeight: 36,
    disableScrollHorizontal: true,
    disableScrollVertical: false,
    displayGrid: 'none',
    itemResizeCallback: (item: GridsterItemConfig) => {
      item.$resizeEvent?.next('resize')
      this.mobile.set(window.innerWidth < 1024)
    },
  }

  public ngOnInit(): void {
    this.io = this.$ws.connectToNamespace('status')

    // Going from one kiosk URL to another reuses this page, so follow the route rather than reading it once
    this.$route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const slug = params.get('slug') ?? ''
      if (slug !== this.slug) {
        this.slug = slug
        if (this.connected()) {
          this.state.set('loading')
          this.loadDashboard()
        }
      }
    })

    this.io.connected!.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.connected.set(true)
      this.io.socket.emit('monitor-server-status')
      // Every (re)connect: an admin may have changed the dashboard while the screen was offline
      this.loadDashboard()
    })

    listenUntilDestroyed(this.destroyRef, this.io.socket).on('disconnect', () => {
      this.connected.set(false)
    })

    listenUntilDestroyed(this.destroyRef, this.io.socket).on('homebridge-status', (data: HomebridgeStatusResponse) => {
      // After a UI update the screen would keep running the old code, possibly for weeks
      if (data.packageVersion && data.packageVersion !== this.$settings.uiVersion) {
        window.location.reload()
      }
    })

    this.sessionTimer = setInterval(() => void this.$auth.checkAndRefreshIfNeeded(), KIOSK_SESSION_CHECK_MS)
    void this.requestWakeLock()
  }

  public ngOnDestroy(): void {
    clearInterval(this.sessionTimer)
    void this.wakeLock?.release().catch(() => {})
    this.wakeLock = null
    this.ignoredSaves.complete()
    this.io.end!()
  }

  public isShown(item: Widget): boolean {
    return !(item.hideOnMobile && this.mobile()) && !(item.hideOnDesktop && !this.mobile())
  }

  public async toggleFullscreen(): Promise<void> {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen()
      } else {
        await document.documentElement.requestFullscreen()
      }
    } catch (e) {
      // Not allowed here (such as an iPhone browser): the screen still works, just with the browser's own bars
      console.warn('Full screen is not available:', e)
    }
  }

  public exitKiosk(): void {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {})
    }
    void this.$router.navigate(['/'])
  }

  public onFullscreenChange(): void {
    this.isFullscreen.set(!!document.fullscreenElement)
  }

  public onVisibilityChange(): void {
    // The browser drops a wake lock whenever the page is hidden, so take it again when it comes back
    if (document.visibilityState === 'visible') {
      void this.requestWakeLock()
    }
  }

  private loadDashboard(): void {
    this.io.request('get-kiosk-dashboard', { slug: this.slug || undefined }).subscribe({
      next: (response: { id: string, name: string, layout: GridsterItemConfig[] }) => {
        const { widgets } = prepareDashboardWidgets(response.layout ?? [], {
          isAdmin: !!this.$auth.user.admin,
          matterSupported: this.$settings.isFeatureEnabled('matterSupport'),
          accessoriesEnabled: !!this.$settings.env.enableAccessories,
        })
        this.dashboardName.set(response.id === DEFAULT_DASHBOARD_ID
          ? this.$translate.instant('status.dashboards.default_name')
          : response.name)
        this.widgets.set(widgets.map(item => ({
          ...item,
          $resizeEvent: new Subject(),
          $configureEvent: new Subject(),
          $saveWidgetsEvent: this.ignoredSaves,
          draggable: false,
        }) as Widget))
        this.state.set('ready')
        this.$settings.setPageTitle(this.dashboardName())
      },
      error: (error: { error?: string }) => {
        this.state.set(error?.error === 'Dashboard not found.'
          ? 'not-found'
          : 'error')
      },
    })
  }

  private async requestWakeLock(): Promise<void> {
    const wakeLockApi = (navigator as Navigator & {
      wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> }
    }).wakeLock
    if (!wakeLockApi || (this.wakeLock && !this.wakeLock.released)) {
      return
    }
    try {
      this.wakeLock = await wakeLockApi.request('screen')
    } catch (e) {
      // Refused (battery saver, or not a secure context such as plain http on the local network): the screen
      // follows the device's own sleep setting instead
      console.warn('Could not keep the screen awake:', e)
    }
  }
}
