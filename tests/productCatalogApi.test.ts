import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => vi.fn())
vi.mock('../app/services/http', () => ({ api }))

import {
  createProductCatalogItem,
  deleteProductCatalogImage,
  deleteProductCatalogItem,
  getProductCatalogItem,
  getProductCatalogSummary,
  listProductCatalog,
  setProductCatalogBulkStatus,
  setProductCatalogStatus,
  updateProductCatalogItem,
  uploadProductCatalogImage,
} from '../app/services/admin/productCatalogApi'

const token = 'platform-access-token'
const productInput = {
  code: 'SKU-001',
  name: 'Ceylon Tea',
  brand: 'Island Leaf',
  categoryId: 'beverages',
  active: true,
  keywords: ['tea', 'ceylon'],
}

describe('product catalog API client', () => {
  beforeEach(() => api.mockReset())

  it('lists catalog records with server-side filtering, pagination and sorting', async () => {
    const query = { search: 'tea', categoryId: 'beverages', active: true, page: 2, pageSize: 10, sortBy: 'name' as const, descending: true }
    await listProductCatalog(token, query)

    expect(api).toHaveBeenCalledWith('/platform/product-catalog', { token, query })
  })

  it('loads one record and the catalog summary', async () => {
    await getProductCatalogItem(token, 'product/1')
    await getProductCatalogSummary(token)

    expect(api).toHaveBeenNthCalledWith(1, '/platform/product-catalog/product%2F1', { token })
    expect(api).toHaveBeenNthCalledWith(2, '/platform/product-catalog/summary', { token })
  })

  it('creates and updates catalog records with the supplied DTO', async () => {
    await createProductCatalogItem(token, { ...productInput, imageId: 'IMG-001' })
    await updateProductCatalogItem(token, 'product-1', productInput)

    expect(api).toHaveBeenNthCalledWith(1, '/platform/product-catalog', {
      method: 'POST',
      token,
      body: { ...productInput, imageId: 'IMG-001' },
    })
    expect(api).toHaveBeenNthCalledWith(2, '/platform/product-catalog/product-1', {
      method: 'PUT',
      token,
      body: productInput,
    })
  })

  it('uses the dedicated status and bulk-status endpoints', async () => {
    await setProductCatalogStatus(token, 'product-1', false)
    await setProductCatalogBulkStatus(token, ['product-1', 'product-2'], true)

    expect(api).toHaveBeenNthCalledWith(1, '/platform/product-catalog/product-1/status', {
      method: 'PATCH',
      token,
      body: { active: false },
    })
    expect(api).toHaveBeenNthCalledWith(2, '/platform/product-catalog/bulk/status', {
      method: 'POST',
      token,
      body: { ids: ['product-1', 'product-2'], active: true },
    })
  })

  it('uploads multipart images and deletes records and images without expecting a body', async () => {
    const file = new File(['image'], 'tea.png', { type: 'image/png' })
    await uploadProductCatalogImage(token, 'product-1', file, 'IMG-001')
    await deleteProductCatalogImage(token, 'product-1')
    await deleteProductCatalogItem(token, 'product-1')

    const upload = api.mock.calls[0] as [string, { method: string; token: string; body: FormData }]
    expect(upload[0]).toBe('/platform/product-catalog/product-1/image')
    expect(upload[1].method).toBe('POST')
    expect(upload[1].token).toBe(token)
    expect(upload[1].body.get('file')).toBe(file)
    expect(upload[1].body.get('imageId')).toBe('IMG-001')
    expect(api).toHaveBeenNthCalledWith(2, '/platform/product-catalog/product-1/image', {
      method: 'DELETE',
      token,
      body: undefined,
    })
    expect(api).toHaveBeenNthCalledWith(3, '/platform/product-catalog/product-1', {
      method: 'DELETE',
      token,
      body: undefined,
    })
  })
})
