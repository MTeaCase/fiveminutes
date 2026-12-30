import { assetPaths, type Asset } from './assets'

export function publicUrl(path: string) {
  return import.meta.env.BASE_URL + path.split('/').map(encodeURIComponent).join('/')
}

export async function findAsset(asset: Asset, signal?: AbortSignal): Promise<string | undefined> {
  for (const path of assetPaths(asset)) {
    const url = publicUrl(path)
    const timeout = AbortSignal.timeout(5000)
    try {
      const response = await fetch(url, { method: 'HEAD', cache: 'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
      const type = response.headers.get('content-type') ?? ''
      const prefix = asset.kind === 'bgm' || asset.kind === 'voice' ? 'audio/' : 'image/'
      if (response.ok && (type.startsWith(prefix) || type.startsWith('application/octet-stream'))) return url
    } catch {
      if (signal?.aborted) return
    }
  }
}
