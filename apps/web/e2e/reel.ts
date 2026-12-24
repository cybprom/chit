// Records phones side by side and keeps only the beats asked for, each under its caption, as
// one video. Encodes WebM with the ffmpeg Playwright ships, and an H.264 MP4 beside it when
// an ffmpeg is on PATH.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, type BrowserContext, devices, type Page } from '@playwright/test'
import { link } from './seed.ts'

const FPS = 25
const PHONE = { width: 390, height: 844 }
// Under this, a README or a post can carry it.
const LIMIT = 5 * 1024 * 1024

type Phone = { readonly page: Page; readonly context: BrowserContext; readonly net: Awaited<ReturnType<typeof link>>; readonly started: number }
type Cut = { readonly caption: string; readonly from: number; readonly to: number }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function bundledFfmpeg(): string {
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), 'Library/Caches/ms-playwright'), join(homedir(), '.cache/ms-playwright'), process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'ms-playwright')]
  for (const root of roots) {
    if (!root || !existsSync(root)) continue
    for (const dir of readdirSync(root).filter((d) => d.startsWith('ffmpeg')).sort().reverse()) {
      for (const name of ['ffmpeg-mac', 'ffmpeg-linux', 'ffmpeg-win64.exe']) if (existsSync(join(root, dir, name))) return join(root, dir, name)
    }
  }
  throw new Error('No ffmpeg from Playwright: run `pnpm exec playwright install ffmpeg`.')
}

const run = (bin: string, args: string[]) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(bin, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'inherit', 'inherit'] })
    child.on('error', reject)
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${bin} exited ${code}`))))
  })

export class Reel {
  readonly phones: Phone[] = []
  readonly #cuts: Cut[] = []
  readonly #dir = mkdtempSync(join(tmpdir(), 'chit-reel-'))

  constructor(readonly browser: Browser) {}

  async phone(): Promise<Phone> {
    const context = await this.browser.newContext({ ...devices['Pixel 7'], viewport: PHONE, recordVideo: { dir: join(this.#dir, 'raw'), size: PHONE } })
    const page = await context.newPage()
    // A video starts at its page's first paint, so paint now and count from here.
    await page.setContent('<p>.</p>')
    const started = Date.now()
    const phone = { page, context, net: await link(context), started }
    this.phones.push(phone)
    return phone
  }

  // Keeps what `act` shows under one caption: `lead` before it, then still until the beat is
  // `length` long, and never less than `hold` after it.
  async beat(caption: string, act: () => Promise<void>, { lead = 1500, length = 0, hold = 1500 } = {}): Promise<void> {
    const from = Date.now()
    await sleep(lead)
    await act()
    await sleep(Math.max(hold, from + length - Date.now()))
    this.#cuts.push({ caption, from, to: Date.now() })
  }

  // Closes every phone, then writes `<out>.webm`, `<out>.png` (the last frame of beat `still`)
  // and, with an ffmpeg on PATH, `<out>.mp4`. Returns the WebM's size in bytes.
  async render(out: string, still: number): Promise<number> {
    const videos: string[] = []
    for (const { page, context } of this.phones) {
      await context.close()
      const path = await page.video()?.path()
      if (path === undefined) throw new Error('reel: no video')
      videos.push(path)
    }
    const ffmpeg = bundledFfmpeg()
    const frames: string[] = []
    let stillFrame = -1
    for (const [c, cut] of this.#cuts.entries()) {
      for (const [p, phone] of this.phones.entries()) {
        const dir = join(this.#dir, `cut${c}`, `phone${p}`)
        mkdirSync(dir, { recursive: true })
        const at = ((cut.from - phone.started) / 1000).toFixed(3)
        const length = ((cut.to - cut.from) / 1000).toFixed(3)
        await run(ffmpeg, ['-i', videos[p] ?? '', '-ss', at, '-t', length, '-r', String(FPS), join(dir, '%06d.png')])
      }
      const count = Math.min(...this.phones.map((_, p) => readdirSync(join(this.#dir, `cut${c}`, `phone${p}`)).length))
      for (let i = 1; i <= count; i++) frames.push(`${c}/${i}`)
      if (c === still) stillFrame = frames.length - 1
    }
    const jpegs = await this.#composite(frames, stillFrame, `${out}.png`)
    // One file of every frame in turn: Playwright's ffmpeg reads no pipe.
    const stream = join(this.#dir, 'stage.mjpeg')
    writeFileSync(stream, Buffer.concat(jpegs.map((file) => readFileSync(file))))
    const input = ['-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', stream]
    let size = Number.POSITIVE_INFINITY
    for (let crf = 34; size > LIMIT && crf <= 50; crf += 4) {
      await run(ffmpeg, [...input, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-b:v', '0', '-crf', String(crf), '-deadline', 'good', '-cpu-used', '2', '-row-mt', '1', '-an', `${out}.webm`])
      size = statSync(`${out}.webm`).size
    }
    if (spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0) {
      await run('ffmpeg', [...input, '-c:v', 'libx264', '-vf', 'scale=out_range=tv,format=yuv420p', '-crf', '23', '-preset', 'slow', '-movflags', '+faststart', '-an', `${out}.mp4`])
    } else console.log(`No ffmpeg on PATH: ${out}.mp4 skipped.`)
    rmSync(this.#dir, { recursive: true, force: true })
    return size
  }

  // Each frame of the phones laid side by side on the app's own surface and type, captioned.
  async #composite(frames: string[], still: number, png: string): Promise<string[]> {
    const origin = new URL(this.phones[0]?.page.url() ?? '').origin
    const width = this.phones.length * PHONE.width + (this.phones.length + 1) * 24
    // Not the project's phone: a mobile page with no viewport tag lays out 980 wide and shrinks.
    const context = await this.browser.newContext({ viewport: { width, height: PHONE.height + 112 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false })
    const page = await context.newPage()
    const index = await (await fetch(origin)).text()
    const css = [...index.matchAll(/href="(\/assets\/[^"]+\.css)"/g)].map((m) => `<link rel="stylesheet" href="${m[1]}">`).join('')
    const phones = this.phones.map((_, p) => `<img id="p${p}" alt="">`).join('')
    const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width">${css}<style>
      html, body { margin: 0; background: var(--color-surface); }
      .phones { display: flex; gap: var(--spacing-24); padding: var(--spacing-24) var(--spacing-24) 0; }
      img { display: block; width: ${PHONE.width}px; height: ${PHONE.height}px; }
      p { margin: 0; padding: var(--spacing-24); text-align: center; color: var(--ink);
          font-family: var(--font-words); font-size: var(--text-title); font-weight: var(--text-title--font-weight);
          line-height: var(--text-title--line-height); letter-spacing: var(--text-title--letter-spacing); }
    </style></head><body><div class="phones">${phones}</div><p id="caption"></p></body></html>`
    await page.route(`${origin}/__reel/**`, (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/__reel/') return route.fulfill({ contentType: 'text/html', body: html })
      return route.fulfill({ contentType: 'image/png', body: readFileSync(join(this.#dir, path.slice('/__reel/'.length))) })
    })
    await page.goto(`${origin}/__reel/`)
    await page.evaluate(() => document.fonts.ready)
    const out = join(this.#dir, 'stage')
    mkdirSync(out)
    const jpegs: string[] = []
    for (const [i, frame] of frames.entries()) {
      const [c, n] = frame.split('/')
      const name = `${String(n).padStart(6, '0')}.png`
      await page.evaluate(
        async ({ srcs, caption }) => {
          const imgs = [...document.querySelectorAll('img')]
          imgs.forEach((img, p) => {
            img.src = srcs[p] ?? ''
          })
          const text = document.getElementById('caption')
          if (text) text.textContent = caption
          await Promise.all(imgs.map((img) => img.decode()))
        },
        { srcs: this.phones.map((_, p) => `/__reel/cut${c}/phone${p}/${name}`), caption: this.#cuts[Number(c)]?.caption ?? '' },
      )
      const file = join(out, `${String(i).padStart(6, '0')}.jpg`)
      writeFileSync(file, await page.screenshot({ type: 'jpeg', quality: 92 }))
      jpegs.push(file)
      if (i === still) writeFileSync(png, await page.screenshot({ type: 'png' }))
    }
    await context.close()
    return jpegs
  }
}
