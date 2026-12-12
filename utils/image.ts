// 豆袋照片的前端壓縮。
// 依《01-資料庫規格》§7 與《03-介面規範》§8：長邊 1600px、品質 0.8、
// 轉 WebP、單檔上限 2MB。壓縮在上傳前完成，避免手機原圖直接進 Storage。
//
// **畫布用完一定要釋放（寬高設成 0）**（2026-12-11）。iOS Safari 的畫布記憶體有上限，
// 同一個分頁建了很多張沒釋放的畫布之後，轉檔會失敗；這時不能把它當成「照片太大」或「格式不支援」，
// 要說是裝置暫時無法處理（`PhotoProcessError` 的三種原因）。

import { thumbSize } from './beanPhoto.ts'

const MAX_EDGE = 1600
const QUALITY = 0.8
const MAX_BYTES = 2 * 1024 * 1024

export interface CompressedImage {
  blob: Blob
  ext: string
  width: number
  height: number
}

/**
 * 壓縮失敗的原因。畫面上的字依原因分開（《03》§5.5 的系統口吻）：
 *   too_large：轉檔成功，但壓縮後仍超過 2MB
 *   unprocessable：裝置暫時無法處理（畫布建不起來、轉檔沒有成功、拿到的不是要求的格式，
 *                  以及瀏覽器本來就能解的格式卻解碼失敗，例如記憶體不足時的 JPEG）
 *   unsupported：瀏覽器本來就解不開的格式（例如不是 Safari 的 HEIC）
 */
export type PhotoProcessReason = 'too_large' | 'unprocessable' | 'unsupported'

export const PHOTO_PROCESS_MESSAGES: Record<PhotoProcessReason, string> = {
  too_large: '這張照片壓縮後仍超過 2MB，請換一張或先裁切',
  unprocessable: '目前無法處理照片，請重新開啟後再試。',
  // 和拍豆袋辨識的格式訊息同一句（utils/beanPhotoMessages.ts 的 unsupported_photo）
  unsupported: '不支援此照片格式，請上傳 JPEG 或 PNG 檔案。',
}

export class PhotoProcessError extends Error {
  readonly reason: PhotoProcessReason
  /** 實際原因，給 console 除錯用；畫面上只顯示 message */
  readonly detail: string | undefined
  constructor(reason: PhotoProcessReason, detail?: string) {
    super(PHOTO_PROCESS_MESSAGES[reason])
    this.name = 'PhotoProcessError'
    this.reason = reason
    this.detail = detail
  }
}

/** 壓縮丟出來的錯誤是哪一種。不是 PhotoProcessError 的（意料之外的例外）當成裝置暫時無法處理 */
export function photoProcessReason(error: unknown): PhotoProcessReason {
  return error instanceof PhotoProcessError ? error.reason : 'unprocessable'
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))
}

/** 釋放畫布的記憶體。iOS Safari 不會在畫布沒人用之後馬上回收，寬高設成 0 才會 */
function release(canvas: HTMLCanvasElement | null) {
  if (!canvas) return
  canvas.width = 0
  canvas.height = 0
}

/**
 * WebP 優先。Safari 不支援 WebP 編碼，toBlob 會回 null 或退回 PNG，此時改用 JPEG。
 * **JPEG 也要檢查 blob.type**：瀏覽器轉不出要求的格式時會不說一聲地改出 PNG
 * （1600px 的 PNG 動輒好幾 MB），那是轉檔失敗，不是照片太大
 */
async function encode(canvas: HTMLCanvasElement) {
  const webp = await toBlob(canvas, 'image/webp', QUALITY)
  if (webp && webp.type === 'image/webp') return { blob: webp, ext: 'webp' }
  const jpeg = await toBlob(canvas, 'image/jpeg', QUALITY)
  if (!jpeg) throw new PhotoProcessError('unprocessable', 'JPEG 轉檔沒有成功（toBlob 回 null）')
  if (jpeg.type !== 'image/jpeg') throw new PhotoProcessError('unprocessable', `要求 JPEG，拿到 ${jpeg.type || '沒有格式'}`)
  return { blob: jpeg, ext: 'jpg' }
}

function drawScaled(bitmap: ImageBitmap, width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    release(canvas)
    throw new PhotoProcessError('unprocessable', '畫布建不起來（getContext 回 null）')
  }
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bitmap, 0, 0, width, height)
  return canvas
}

/** 每一個瀏覽器都解得開的格式 */
const DECODABLE = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
/** 只有 Safari（iPhone、iPad 上所有瀏覽器都是 Safari 的核心）解得開的格式 */
const DECODABLE_ON_SAFARI = new Set(['image/heic', 'image/heif'])

/**
 * Safari 的核心（WebKit）。iPhone 上的 Chrome（CriOS）、Firefox（FxiOS）也是；
 * 桌面與 Android 的 Chrome、Edge 的 UA 也帶 AppleWebKit，但另外有 Chrome/、Edg/、Android，排除
 */
export function isSafariEngine(userAgent: string) {
  return /AppleWebKit/.test(userAgent) && !/Chrome\/|Chromium\/|Edg\/|Android/.test(userAgent)
}

/** 這個格式瀏覽器本來就解得開嗎（2026-12-11）。解得開卻失敗的，是裝置暫時的問題，不是格式 */
export function isBrowserDecodable(type: string, userAgent: string) {
  const t = type.toLowerCase()
  return DECODABLE.has(t) || (DECODABLE_ON_SAFARI.has(t) && isSafariEngine(userAgent))
}

/**
 * 解碼失敗時依格式分：瀏覽器本來就能解的（JPEG、PNG、WebP、GIF，Safari 上另加 HEIC、HEIF）
 * 卻失敗，多半是記憶體不足，算 unprocessable；其他格式才是 unsupported
 */
async function decode(source: Blob) {
  try {
    return await createImageBitmap(source)
  }
  catch (e) {
    const userAgent = globalThis.navigator?.userAgent ?? ''
    const reason = isBrowserDecodable(source.type, userAgent) ? 'unprocessable' : 'unsupported'
    throw new PhotoProcessError(reason, `解不開這張照片（${source.type || '沒有格式'}）：${String(e)}`)
  }
}

/**
 * 接受 Blob 而不只是 File：裁切後拿到的是 canvas 轉出來的 Blob，
 * 它要走完全相同的壓縮流程（長邊、品質、WebP、2MB 上限）。
 * File 本來就是 Blob 的子型別，既有的呼叫端不受影響。
 */
export async function compressBeanPhoto(file: Blob): Promise<CompressedImage> {
  // 封面那邊選照片時已經先擋掉（PhotoField 的「這個檔案不是圖片」），會走到這裡的只有辨識
  if (!file.type.startsWith('image/')) {
    throw new PhotoProcessError('unsupported', `不是圖片（${file.type || '沒有格式'}）`)
  }

  const bitmap = await decode(file)
  let canvas: HTMLCanvasElement | null = null
  try {
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))

    canvas = drawScaled(bitmap, width, height)
    bitmap.close?.()

    const encoded = await encode(canvas)
    let blob = encoded.blob
    const ext = encoded.ext

    // 極端情況（例如超大尺寸的照片牆）再降一次品質。格式不對的不採用
    if (blob.size > MAX_BYTES) {
      const type = ext === 'webp' ? 'image/webp' : 'image/jpeg'
      const retry = await toBlob(canvas, type, 0.6)
      if (retry && retry.type === type) blob = retry
    }
    if (blob.size > MAX_BYTES) {
      throw new PhotoProcessError('too_large')
    }

    return { blob, ext, width, height }
  }
  finally {
    bitmap.close?.()
    release(canvas)
  }
}

/**
 * 縮圖（utils/beanPhoto.ts）：從壓縮過的原圖再縮一次，長邊 THUMB_MAX_EDGE。
 * 格式規則與原圖相同（WebP 優先，不支援時 JPEG）
 */
export async function makeBeanThumbnail(source: Blob): Promise<CompressedImage> {
  const bitmap = await decode(source)
  let canvas: HTMLCanvasElement | null = null
  try {
    const { width, height } = thumbSize(bitmap.width, bitmap.height)
    canvas = drawScaled(bitmap, width, height)
    bitmap.close?.()
    const { blob, ext } = await encode(canvas)
    return { blob, ext, width, height }
  }
  finally {
    bitmap.close?.()
    release(canvas)
  }
}
