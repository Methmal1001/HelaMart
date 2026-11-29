import { afterEach, describe, expect, it, vi } from 'vitest'
import { apiImage } from '../app/services/http'

const fetchMock = vi.fn()

describe('authenticated API images', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    fetchMock.mockReset()
  })

  it('fetches API image URLs with the platform bearer token', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'https://api.example.test/api' } }))
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValue(new Response(new Blob(['image']), { status: 200, headers: { 'Content-Type': 'image/webp' } }))

    const objectUrl = await apiImage('/platform/product-catalog/images/1.webp', 'platform-token')

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.example.test/api/platform/product-catalog/images/1.webp',
      { headers: { Accept: 'image/*', Authorization: 'Bearer platform-token' } },
    )
    expect(objectUrl).toMatch(/^blob:/)
    URL.revokeObjectURL(objectUrl)
  })

  it('preserves backend error messages for protected images', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'https://api.example.test/api' } }))
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ status: 403, message: 'Platform access required.', code: 'FORBIDDEN' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    }))

    await expect(apiImage('https://api.example.test/api/platform/images/1', 'platform-token'))
      .rejects.toMatchObject({ status: 403, message: 'Platform access required.', code: 'FORBIDDEN' })
  })

  it('does not send credentials to an image URL outside the API origin', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'https://api.example.test/api' } }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(apiImage('https://untrusted.example/image.webp', 'platform-token'))
      .rejects.toMatchObject({ status: 400 })
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
