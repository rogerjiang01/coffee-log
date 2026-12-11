// 豆袋照片的前端壓縮失敗時顯示哪一句（utils/image.ts，2026-12-11）。
//
// iOS Safari 同一個分頁處理過很多張照片之後，同一張照片突然失敗：封面顯示「超過 2MB」、辨識顯示「不支援此照片格式」，
// 重開 Safari 就恢復。兩句都說錯了原因。這裡用假的畫布與 createImageBitmap 在 Node 裡跑真正的壓縮函式，守住：
//   - 轉 JPEG 拿到的不是 JPEG（瀏覽器不說一聲地改出 PNG）：裝置暫時無法處理，不是「超過 2MB」
//   - 畫布建不起來（getContext 回 null）：裝置暫時無法處理
//   - 瀏覽器解不開的照片：才是「不支援此照片格式」
//   - 用完的畫布寬高都設成 0（釋放記憶體）

import { read } from '../helpers/ui-source.mjs'
import { createReport } from '../helpers/report.mjs'
import { PHOTO_PROCESS_MESSAGES, compressBeanPhoto, makeBeanThumbnail, photoProcessReason } from '../../utils/image.ts'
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
}

interface FakeCanvas { width: number, height: number, getContext: () => unknown, toBlob: (cb: (b: Blob | null) => void, type: string) => void }

/** 換上假的瀏覽器 API，跑完換回來。回傳建過的畫布，檢查有沒有釋放 */
async function withFakeBrowser<T>(options: FakeOptions, body: () => Promise<T>): Promise<{ result?: T, error?: unknown, canvases: FakeCanvas[] }> {
  const g = globalThis as Record<string, unknown>
  const saved = { document: g.document, createImageBitmap: g.createImageBitmap }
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
  }
}

const photo = () => new Blob([new Uint8Array(10)], { type: 'image/jpeg' })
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

  r.section('瀏覽器解不開的照片')
  {
    const { error } = await withFakeBrowser({ decodeFails: true }, () => compressBeanPhoto(photo()))
    r.check(coverText(error) === UNSUPPORTED, `封面：「${UNSUPPORTED}」`)
    r.check(readText(error) === UNSUPPORTED && beanReadFailureFromPhoto(error).reason === 'unsupported_photo', '辨識：不支援此照片格式')
    const notImage = await withFakeBrowser({}, () => compressBeanPhoto(new Blob(['x'], { type: 'text/plain' })))
    r.check(readText(notImage.error) === UNSUPPORTED, '不是圖片的檔案（只有辨識會走到）：不支援此照片格式')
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
  }

  return r.finish()
}
