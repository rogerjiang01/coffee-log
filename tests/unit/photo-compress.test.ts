// 豆袋照片的前端壓縮失敗時顯示哪一句（utils/image.ts，2026-12-11）。
//
// iOS Safari 同一個分頁處理過很多張照片之後，同一張照片突然失敗：封面顯示「超過 2MB」、辨識顯示「不支援此照片格式」，
// 重開 Safari 就恢復。兩句都說錯了原因。這裡用假的畫布與 createImageBitmap 在 Node 裡跑真正的壓縮函式，守住：
//   - 轉 JPEG 拿到的不是 JPEG（瀏覽器不說一聲地改出 PNG）：裝置暫時無法處理，不是「超過 2MB」
//   - 畫布建不起來（getContext 回 null）：裝置暫時無法處理
//   - 瀏覽器本來就解不開的格式解碼失敗：才是「不支援此照片格式」
//   - JPEG、PNG 這類瀏覽器能解的格式卻解碼失敗（記憶體不足）：裝置暫時無法處理（2026-12-11）
//   - 用完的畫布寬高都設成 0（釋放記憶體）

import { read } from '../helpers/ui-source.mjs'
import { createReport } from '../helpers/report.mjs'
import { PHOTO_PROCESS_MESSAGES, compressBeanPhoto, isBrowserDecodable, isSafariEngine, makeBeanThumbnail, photoProcessReason } from '../../utils/image.ts'
import { beanReadFailureFromPhoto } from '../../utils/beanPhotoFill.ts'
import { BEAN_PHOTO_ERRORS } from '../../utils/beanPhotoMessages.ts'
import { errorText } from '../../utils/errorMessage.ts'

interface FakeOptions {
  /** createImageBitmap 失敗（瀏覽器解不開） */
  decodeFails?: boolean
  /** getContext('2d') 回 null（畫布建不起來） */
  noContext?: boolean
  /** 每一種要求的格式，實際拿到什麼格式；null 表示 toBlob 回 null */
  produces?: Record<string, string | null>
  /** 產出的檔案大小（bytes） */
  size?: number
  /** navigator.userAgent；沒給是桌面 Chrome */
  userAgent?: string
}

interface FakeCanvas { width: number, height: number, getContext: () => unknown, toBlob: (cb: (b: Blob | null) => void, type: string) => void }

/** 換上假的瀏覽器 API，跑完換回來。回傳建過的畫布，檢查有沒有釋放 */
async function withFakeBrowser<T>(options: FakeOptions, body: () => Promise<T>): Promise<{ result?: T, error?: unknown, canvases: FakeCanvas[] }> {
  const g = globalThis as Record<string, unknown>
  const saved = { document: g.document, createImageBitmap: g.createImageBitmap, navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator') }
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: options.userAgent ?? UA.chrome }, configurable: true, writable: true })
  const canvases: FakeCanvas[] = []
  g.createImageBitmap = async () => {
    if (options.decodeFails) throw new DOMException('The source image could not be decoded.', 'InvalidStateError')
    return { width: 4032, height: 3024, close() {} }
  }
  g.document = {
    createElement: () => {
      const canvas: FakeCanvas = {
        width: 0,
        height: 0,
        getContext: () => options.noContext ? null : { drawImage() {}, imageSmoothingQuality: 'low' },
        toBlob(cb, type) {
          const out = options.produces && type in options.produces ? options.produces[type] : type
          queueMicrotask(() => cb(out === null ? null : new Blob([new Uint8Array(options.size ?? 300_000)], { type: out })))
        },
      }
      canvases.push(canvas)
      return canvas
    },
  }
  try {
    return { result: await body(), canvases }
  }
  catch (error) {
    return { error, canvases }
  }
  finally {
    g.document = saved.document
    g.createImageBitmap = saved.createImageBitmap
    if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator)
    else delete g.navigator
  }
}

const UA = {
  chrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  edge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
  firefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0',
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15',
}

const photo = (type = 'image/jpeg') => new Blob([new Uint8Array(10)], { type })
/** Safari：不支援 WebP 編碼，要 WebP 時給 PNG */
const SAFARI = { 'image/webp': 'image/png' }
const released = (canvases: FakeCanvas[]) => canvases.length > 0 && canvases.every(c => c.width === 0 && c.height === 0)

/** 封面那邊顯示的字（PhotoField 經過 errorText） */
const coverText = (e: unknown) => errorText(e)
/** 辨識那邊顯示的字 */
const readText = (e: unknown) => beanReadFailureFromPhoto(e).message

export default async function run() {
  const r = createReport('豆袋照片的壓縮：失敗時依原因顯示')

  const DEVICE = PHOTO_PROCESS_MESSAGES.unprocessable
  const TOO_LARGE = PHOTO_PROCESS_MESSAGES.too_large
  const UNSUPPORTED = PHOTO_PROCESS_MESSAGES.unsupported

  r.section('三句訊息')
  r.check(DEVICE === '目前無法處理照片，請重新開啟後再試。', `裝置暫時無法處理：「${DEVICE}」`)
  r.check(TOO_LARGE === '這張照片壓縮後仍超過 2MB，請換一張或先裁切', '真的超過 2MB：維持原本那一句')
  r.check(UNSUPPORTED === BEAN_PHOTO_ERRORS.unsupported_photo.message, '格式不支援：和辨識的伺服器訊息同一句')

  r.section('正常的情況')
  {
    const safari = await withFakeBrowser({ produces: SAFARI }, () => compressBeanPhoto(photo()))
    r.check(safari.result?.ext === 'jpg' && safari.result.blob.type === 'image/jpeg', 'Safari：WebP 退回 PNG 時改用 JPEG')
    r.check(safari.result?.width === 1600 && safari.result.height === 1200, '長邊縮到 1600')
    r.check(released(safari.canvases), '用完的畫布寬高設成 0')
    const chrome = await withFakeBrowser({}, () => compressBeanPhoto(photo()))
    r.check(chrome.result?.ext === 'webp', '支援 WebP 的瀏覽器：WebP')
    r.check(released(chrome.canvases), '用完的畫布寬高設成 0（WebP）')
    const thumb = await withFakeBrowser({ produces: SAFARI }, () => makeBeanThumbnail(photo()))
    r.check(thumb.result?.ext === 'jpg' && released(thumb.canvases), '縮圖：一樣走 JPEG 退路，畫布也釋放')
  }

  r.section('JPEG 退回成 PNG（iOS Safari 處理過很多張照片之後）')
  {
    // 1600px 的 PNG 動輒好幾 MB：以前會被當成「超過 2MB」
    const { error, canvases } = await withFakeBrowser({ produces: { ...SAFARI, 'image/jpeg': 'image/png' }, size: 3_000_000 }, () => compressBeanPhoto(photo()))
    r.check(photoProcessReason(error) === 'unprocessable', '當成轉檔失敗，不是照片太大')
    r.check(coverText(error) === DEVICE, `封面：「${DEVICE}」`)
    r.check(readText(error) === DEVICE, `辨識：「${DEVICE}」，不是「不支援此照片格式」`)
    r.check(beanReadFailureFromPhoto(error).actionLabel === '重新拍攝', '辨識：配「重新拍攝」（沒有壓縮好的照片可以重送）')
    r.check(released(canvases), '失敗時畫布也釋放')
  }
  {
    const { error } = await withFakeBrowser({ produces: { ...SAFARI, 'image/jpeg': null } }, () => compressBeanPhoto(photo()))
    r.check(coverText(error) === DEVICE && readText(error) === DEVICE, 'JPEG 的 toBlob 回 null：一樣是裝置暫時無法處理')
  }
  {
    const { error } = await withFakeBrowser({ produces: { ...SAFARI, 'image/jpeg': 'image/png' } }, () => makeBeanThumbnail(photo()))
    r.check(photoProcessReason(error) === 'unprocessable', '縮圖也檢查 JPEG 的格式')
  }

  r.section('畫布建不起來（getContext 回 null）')
  {
    const { error, canvases } = await withFakeBrowser({ noContext: true }, () => compressBeanPhoto(photo()))
    r.check(coverText(error) === DEVICE, `封面：「${DEVICE}」`)
    r.check(readText(error) === DEVICE, `辨識：「${DEVICE}」`)
    r.check(released(canvases), '建不起來的那張畫布也釋放')
  }

  r.section('真的超過 2MB')
  {
    const { error } = await withFakeBrowser({ produces: SAFARI, size: 3_000_000 }, () => compressBeanPhoto(photo()))
    r.check(coverText(error) === TOO_LARGE, `封面：「${TOO_LARGE}」`)
    r.check(readText(error) === TOO_LARGE, '辨識：同一句')
  }

  r.section('瀏覽器本來就解不開的格式')
  {
    const { error } = await withFakeBrowser({ decodeFails: true }, () => compressBeanPhoto(photo('image/heic')))
    r.check(coverText(error) === UNSUPPORTED, `桌面 Chrome 的 HEIC：封面「${UNSUPPORTED}」`)
    r.check(readText(error) === UNSUPPORTED && beanReadFailureFromPhoto(error).reason === 'unsupported_photo', '桌面 Chrome 的 HEIC：辨識「不支援此照片格式」')
    for (const [name, ua] of [['Android Chrome', UA.android], ['Edge', UA.edge], ['Firefox', UA.firefox]] as const) {
      const other = await withFakeBrowser({ decodeFails: true, userAgent: ua }, () => compressBeanPhoto(photo('image/heif')))
      r.check(photoProcessReason(other.error) === 'unsupported', `${name} 的 HEIF：不支援此照片格式`)
    }
    const tiff = await withFakeBrowser({ decodeFails: true, userAgent: UA.iphoneSafari }, () => compressBeanPhoto(photo('image/tiff')))
    r.check(photoProcessReason(tiff.error) === 'unsupported', 'iPhone Safari 的 TIFF（不在能解的清單裡）：不支援此照片格式')
    const notImage = await withFakeBrowser({}, () => compressBeanPhoto(new Blob(['x'], { type: 'text/plain' })))
    r.check(readText(notImage.error) === UNSUPPORTED, '不是圖片的檔案（只有辨識會走到）：不支援此照片格式')
  }

  r.section('瀏覽器本來就能解的格式卻解碼失敗（記憶體不足）')
  {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'IMAGE/JPEG']) {
      const { error } = await withFakeBrowser({ decodeFails: true }, () => compressBeanPhoto(photo(type)))
      r.check(coverText(error) === DEVICE && readText(error) === DEVICE, `${type}：封面與辨識都是「${DEVICE}」`)
    }
    for (const [name, ua] of [['iPhone Safari', UA.iphoneSafari], ['iPhone 上的 Chrome', UA.iphoneChrome], ['Mac Safari', UA.macSafari]] as const) {
      for (const type of ['image/heic', 'image/heif']) {
        const { error } = await withFakeBrowser({ decodeFails: true, userAgent: ua }, () => compressBeanPhoto(photo(type)))
        r.check(photoProcessReason(error) === 'unprocessable', `${name} 的 ${type}：裝置暫時無法處理`)
      }
    }
    const { error } = await withFakeBrowser({ decodeFails: true, userAgent: UA.iphoneSafari }, () => compressBeanPhoto(photo('image/png')))
    r.check(beanReadFailureFromPhoto(error).reason === 'photo_unprocessable' && beanReadFailureFromPhoto(error).actionLabel === '重新拍攝', '辨識：photo_unprocessable，配「重新拍攝」')
    const thumb = await withFakeBrowser({ decodeFails: true, userAgent: UA.iphoneSafari }, () => makeBeanThumbnail(photo('image/jpeg')))
    r.check(photoProcessReason(thumb.error) === 'unprocessable', '縮圖（來源是壓縮過的 JPEG）解碼失敗：裝置暫時無法處理')
  }

  r.section('Safari 的判斷')
  {
    r.check(isSafariEngine(UA.iphoneSafari) && isSafariEngine(UA.iphoneChrome) && isSafariEngine(UA.macSafari), 'iPhone Safari、iPhone 上的 Chrome、Mac Safari：是')
    r.check(!isSafariEngine(UA.chrome) && !isSafariEngine(UA.android) && !isSafariEngine(UA.edge) && !isSafariEngine(UA.firefox) && !isSafariEngine(''), '桌面 Chrome、Android Chrome、Edge、Firefox、沒有 UA：不是')
    r.check(isBrowserDecodable('image/heic', UA.iphoneSafari) && !isBrowserDecodable('image/heic', UA.chrome), 'HEIC 只有 Safari 算能解')
    r.check(!isBrowserDecodable('', UA.iphoneSafari) && !isBrowserDecodable('image/avif-x', UA.chrome), '沒有格式、清單外的格式：不算能解')
  }

  r.section('接線')
  {
    const form = read('components/BeanForm.vue')
    const pick = form.slice(form.indexOf('async function onReadPick('), form.indexOf('function stopReading('))
    r.check(/beanReadFailureFromPhoto\(e\)/.test(pick), 'BeanForm 的辨識：壓縮失敗依原因顯示')
    r.check(!/beanReadFailure\('unsupported_photo'\)/.test(pick), 'BeanForm 的辨識：不再把所有壓縮失敗寫死成「不支援此照片格式」')
    const cropper = read('components/PhotoCropper.client.vue')
    r.check(/canvas\.width = 0/.test(cropper) && /canvas\.height = 0/.test(cropper), '裁切：轉出圖片後釋放畫布')
  }

  r.section('反例：檢查本身會失敗')
  {
    // 拿掉格式檢查的話，JPEG 退回 PNG 會走到 2MB 那一句：模擬舊的判斷
    const oldEncode = (type: string, size: number) => size > 2 * 1024 * 1024 ? TOO_LARGE : type
    r.check(oldEncode('image/png', 3_000_000) !== DEVICE, '舊的判斷（不看格式）會顯示「超過 2MB」，上面那條會抓到')
    const small = await withFakeBrowser({ produces: { ...SAFARI, 'image/jpeg': 'image/png' }, size: 100_000 }, () => compressBeanPhoto(photo()))
    r.check(photoProcessReason(small.error) === 'unprocessable', '格式不對但檔案很小：一樣擋下（看的是格式，不是大小）')
    r.check(!released([{ width: 1600, height: 1200 } as FakeCanvas]), '沒釋放的畫布會被抓到')
    // 解碼失敗的兩個方向都有斷言（HEIC 在 Chrome 是 unsupported、JPEG 是 unprocessable）：不分格式一律回同一種，兩邊總有一邊失敗
  }

  return r.finish()
}
