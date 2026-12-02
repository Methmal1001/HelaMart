import { api } from '../http'

export interface ProductCatalogImage {
  url: string | null
  thumbnailUrl: string | null
  originalFileName: string | null
  mimeType: string | null
  fileSize: number
  width: number
  height: number
}

export interface ProductCatalogItem {
  id: string
  imageId: string
  code: string
  name: string
  brand: string
  keywords: string[]
  categoryId: string
  active: boolean
  image: ProductCatalogImage
  createdAt: string
  updatedAt: string
}

export interface ProductCatalogSummary {
  totalRecords: number
  activeRecords: number
  inactiveRecords: number
  uniqueImageRecords: number
}

export interface ProductCatalogPage {
  items: ProductCatalogItem[]
  page: number
  pageSize: number
  totalCount: number
  totalPages: number
}

export type ProductCatalogSortBy = 'name' | 'code' | 'createdAt' | 'updatedAt' | 'categoryId'

export interface ProductCatalogQuery {
  search?: string
  categoryId?: string
  active?: boolean
  page?: number
  pageSize?: number
  sortBy?: ProductCatalogSortBy
  descending?: boolean
}

/** The image ID is not part of the input: the API generates it as "<Brand>_<product id>". */
export type ProductCatalogInput = Pick<ProductCatalogItem, 'code' | 'name' | 'brand' | 'categoryId' | 'active' | 'keywords'>

const ROOT = '/platform/product-catalog'
const enc = (value: string) => encodeURIComponent(value)
const get = <T>(token: string, path: string, query?: Record<string, string | number | boolean | undefined>) =>
  api<T>(path, { token, query })
const send = <T>(token: string, method: 'POST' | 'PUT' | 'PATCH', path: string, body?: unknown) =>
  api<T>(path, { method, token, body })

export function listProductCatalog(token: string, query: ProductCatalogQuery): Promise<ProductCatalogPage> {
  return get(token, ROOT, { ...query })
}

export function getProductCatalogItem(token: string, id: string): Promise<ProductCatalogItem> {
  return get(token, `${ROOT}/${enc(id)}`)
}

export function getProductCatalogSummary(token: string): Promise<ProductCatalogSummary> {
  return get(token, `${ROOT}/summary`)
}

export function createProductCatalogItem(token: string, input: ProductCatalogInput): Promise<ProductCatalogItem> {
  return send(token, 'POST', ROOT, input)
}

export function updateProductCatalogItem(token: string, id: string, input: ProductCatalogInput): Promise<ProductCatalogItem> {
  return send(token, 'PUT', `${ROOT}/${enc(id)}`, input)
}

export async function deleteProductCatalogItem(token: string, id: string): Promise<void> {
  await send<null>(token, 'POST', `${ROOT}/${enc(id)}/delete`)
}

export function setProductCatalogStatus(token: string, id: string, active: boolean): Promise<ProductCatalogItem> {
  return send(token, 'PATCH', `${ROOT}/${enc(id)}/status`, { active })
}

export function setProductCatalogBulkStatus(token: string, ids: string[], active: boolean): Promise<{ updatedCount: number }> {
  return send(token, 'POST', `${ROOT}/bulk/status`, { ids, active })
}

export function uploadProductCatalogImage(token: string, id: string, file: File): Promise<ProductCatalogItem> {
  const body = new FormData()
  body.append('file', file)
  return send(token, 'POST', `${ROOT}/${enc(id)}/image`, body)
}

export async function deleteProductCatalogImage(token: string, id: string): Promise<void> {
  await send<null>(token, 'POST', `${ROOT}/${enc(id)}/image/delete`)
}
