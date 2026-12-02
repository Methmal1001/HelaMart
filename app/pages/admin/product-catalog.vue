<script setup lang="ts">
import type { TableColumn } from '~/types/admin'
import { STANDARD_CATEGORIES } from '~/data/categories'
import { ROLE_IDS } from '~/data/admin/permissions'
import { ApiError } from '~/services/apiError'
import { apiImage } from '~/services/http'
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
  type ProductCatalogInput,
  type ProductCatalogItem,
  type ProductCatalogSortBy,
  type ProductCatalogSummary,
} from '~/services/admin/productCatalogApi'

definePageMeta({ layout: 'admin', middleware: 'admin', scope: 'platform', permission: 'platform.dashboard', superAdminOnly: true })
useHead({ title: 'Product Catalog' })

const auth = useAdminAuth()
const notify = useAdminNotify()
const { confirm } = useAdminConfirm()

const categories = STANDARD_CATEGORIES.map(({ id, name, shortName }) => ({ id, name: shortName || name }))
const categoryLabel = (id: string) => categories.find((category) => category.id === id)?.name ?? id

const items = ref<ProductCatalogItem[]>([])
const summary = ref<ProductCatalogSummary>({ totalRecords: 0, activeRecords: 0, inactiveRecords: 0, uniqueImageRecords: 0 })
const loading = ref(true)
const saving = ref(false)
const page = ref(1)
const pageSize = 10
const totalCount = ref(0)
const totalPages = ref(1)
const search = ref('')
const categoryFilter = ref('')
const statusFilter = ref<'all' | 'active' | 'inactive'>('all')
const sortBy = ref<ProductCatalogSortBy>('name')
const descending = ref(false)
const selectedIds = ref<string[]>([])
const imageUrls = ref<Record<string, { thumbnail: string; full: string }>>({})
let imageGeneration = 0
let loadGeneration = 0
let searchTimer: ReturnType<typeof setTimeout> | undefined

const columns: TableColumn[] = [
  { key: 'select', label: '', align: 'center' },
  { key: 'image', label: 'Image' },
  { key: 'imageId', label: 'Image ID' },
  { key: 'code', label: 'Code' },
  { key: 'name', label: 'Product name' },
  { key: 'categoryId', label: 'Category' },
  { key: 'keywords', label: 'Keywords' },
  { key: 'active', label: 'Status', align: 'center' },
  { key: 'actions', label: 'Actions', align: 'right' },
]

function revokeImageUrls() {
  imageGeneration++
  for (const urls of Object.values(imageUrls.value)) {
    URL.revokeObjectURL(urls.thumbnail)
    if (urls.full !== urls.thumbnail) URL.revokeObjectURL(urls.full)
  }
  imageUrls.value = {}
}

async function loadImages(records: ProductCatalogItem[]) {
  revokeImageUrls()
  const generation = imageGeneration
  const loaded: Record<string, { thumbnail: string; full: string }> = {}
  let firstError: unknown

  await Promise.all(records.map(async (item) => {
    const fullUrl = item.image?.url
    const thumbnailUrl = item.image?.thumbnailUrl || fullUrl
    if (!fullUrl || !thumbnailUrl) return
    try {
      const thumbnail = await auth.call((token) => apiImage(thumbnailUrl, token))
      const full = thumbnailUrl === fullUrl
        ? thumbnail
        : await auth.call((token) => apiImage(fullUrl, token))
      loaded[item.id] = { thumbnail, full }
    } catch (error) {
      firstError ??= error
    }
  }))

  if (generation !== imageGeneration) {
    for (const urls of Object.values(loaded)) {
      URL.revokeObjectURL(urls.thumbnail)
      if (urls.full !== urls.thumbnail) URL.revokeObjectURL(urls.full)
    }
    return
  }
  imageUrls.value = loaded
  if (firstError) notify.error(firstError)
}

async function loadData() {
  const generation = ++loadGeneration
  loading.value = true
  try {
    const query = {
      search: search.value.trim() || undefined,
      categoryId: categoryFilter.value || undefined,
      active: statusFilter.value === 'all' ? undefined : statusFilter.value === 'active',
      page: page.value,
      pageSize,
      sortBy: sortBy.value,
      descending: descending.value,
    }
    const [result, summaryResult] = await Promise.all([
      auth.call((token) => listProductCatalog(token, query)),
      auth.call(getProductCatalogSummary),
    ])
    if (generation !== loadGeneration) return
    if (result.totalPages > 0 && page.value > result.totalPages) {
      page.value = result.totalPages
      return await loadData()
    }
    items.value = result.items
    totalCount.value = result.totalCount
    totalPages.value = Math.max(1, result.totalPages)
    summary.value = summaryResult
    selectedIds.value = selectedIds.value.filter((id) => result.items.some((item) => item.id === id))
    await loadImages(result.items)
  } catch (error) {
    if (generation === loadGeneration) notify.error(error)
  } finally {
    if (generation === loadGeneration) loading.value = false
  }
}

function replaceCurrentItem(item: ProductCatalogItem) {
  const index = items.value.findIndex((current) => current.id === item.id)
  if (index < 0) items.value = [item, ...items.value]
  else items.value = items.value.map((current) => current.id === item.id ? item : current)
}

onMounted(loadData)
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
  clearLocalPreview()
  revokeImageUrls()
})

function onSearchChange(value: string) {
  search.value = value
  page.value = 1
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => void loadData(), 300)
}

watch([categoryFilter, statusFilter, sortBy, descending], () => {
  page.value = 1
  void loadData()
})

function onPageChange(nextPage: number) {
  page.value = nextPage
  void loadData()
}

function togglePageSelection() {
  const pageIds = items.value.map((item) => item.id)
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.value.includes(id))
  selectedIds.value = allSelected
    ? selectedIds.value.filter((id) => !pageIds.includes(id))
    : [...new Set([...selectedIds.value, ...pageIds])]
}

async function bulkStatus(active: boolean) {
  if (!selectedIds.value.length) return
  saving.value = true
  try {
    const { updatedCount } = await auth.call((token) => setProductCatalogBulkStatus(token, selectedIds.value, active))
    selectedIds.value = []
    notify.ok(`${updatedCount} product${updatedCount === 1 ? '' : 's'} ${active ? 'activated' : 'deactivated'}`)
    await loadData()
  } catch (error) {
    notify.error(error)
  } finally {
    saving.value = false
  }
}

async function toggleStatus(item: ProductCatalogItem) {
  const oldValue = item.active
  item.active = !oldValue
  try {
    await auth.call((token) => setProductCatalogStatus(token, item.id, !oldValue))
    notify.ok(`${item.name} ${oldValue ? 'deactivated' : 'activated'}`)
    await loadData()
  } catch (error) {
    item.active = oldValue
    notify.error(error)
  }
}

const editing = ref<ProductCatalogItem | 'new' | null>(null)
const form = reactive({
  imageId: '',
  code: '',
  name: '',
  brand: '',
  keywords: '',
  active: true,
  categoryId: '',
})
/** Same rule as the API (ProductCatalogService.ImageIdFor): letters, digits and hyphens from the brand, then "_" and the product id. */
const brandSlug = (brand: string) => brand.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'Brand'
/** New product: a preview of the ID the API will generate; existing product: its saved ID. */
const imageIdPreview = computed(() => (editing.value === 'new' ? `${brandSlug(form.brand.trim())}_<system id>` : form.imageId))
const formError = ref('')
const imageFile = ref<File | null>(null)
const removeImageRequested = ref(false)
const localImagePreview = ref('')
const formBusy = ref(false)

const formImageUrl = computed(() =>
  removeImageRequested.value
    ? ''
    : localImagePreview.value || (editing.value && editing.value !== 'new' ? imageUrls.value[editing.value.id]?.full ?? '' : ''),
)
const hasExistingImage = computed(() =>
  editing.value !== null && editing.value !== 'new' && Boolean(editing.value.image?.url || editing.value.image?.thumbnailUrl),
)

function clearLocalPreview() {
  if (localImagePreview.value) URL.revokeObjectURL(localImagePreview.value)
  localImagePreview.value = ''
}

function closeEditor() {
  if (formBusy.value) return
  editing.value = null
  imageFile.value = null
  removeImageRequested.value = false
  formError.value = ''
  clearLocalPreview()
}

function openEdit(item: ProductCatalogItem | 'new') {
  clearLocalPreview()
  editing.value = item
  formError.value = ''
  imageFile.value = null
  removeImageRequested.value = false
  if (item === 'new') {
    Object.assign(form, { imageId: '', code: '', name: '', brand: '', keywords: '', active: true, categoryId: categories[0]?.id ?? '' })
  } else {
    Object.assign(form, {
      imageId: item.imageId,
      code: item.code,
      name: item.name,
      brand: item.brand,
      keywords: item.keywords.join(', '),
      active: item.active,
      categoryId: item.categoryId,
    })
  }
}

function chooseImage(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  imageFile.value = file
  removeImageRequested.value = false
  clearLocalPreview()
  localImagePreview.value = URL.createObjectURL(file)
  formError.value = ''
}

function removeImage() {
  imageFile.value = null
  clearLocalPreview()
  removeImageRequested.value = true
}

function catalogInput(): ProductCatalogInput | null {
  const code = form.code.trim()
  const name = form.name.trim()
  const brand = form.brand.trim()
  if (!code || !name || !brand || !form.categoryId) {
    formError.value = 'Product code, name, brand, and category are required.'
    return null
  }
  if (!categories.some((category) => category.id === form.categoryId)) {
    formError.value = 'Choose a valid product category.'
    return null
  }
  const input: ProductCatalogInput = {
    code,
    name,
    brand,
    categoryId: form.categoryId,
    active: form.active,
    keywords: form.keywords.split(',').map((keyword) => keyword.trim()).filter(Boolean),
  }
  return input
}

async function save() {
  const current = editing.value
  const input = catalogInput()
  if (!input || !current) return
  formBusy.value = true
  formError.value = ''
  try {
    const creating = current === 'new'
    let saved = creating
      ? await auth.call((token) => createProductCatalogItem(token, input))
      : await auth.call((token) => updateProductCatalogItem(token, current.id, input))
    replaceCurrentItem(saved)

    if (creating) {
      editing.value = saved
      form.imageId = saved.imageId
    }

    if (imageFile.value) {
      saved = await auth.call((token) => uploadProductCatalogImage(
        token,
        saved.id,
        imageFile.value!,
      ))
      replaceCurrentItem(saved)
    } else if (removeImageRequested.value && (saved.image?.url || saved.image?.thumbnailUrl)) {
      await auth.call((token) => deleteProductCatalogImage(token, saved.id))
      saved = await auth.call((token) => getProductCatalogItem(token, saved.id))
      replaceCurrentItem(saved)
    }

    editing.value = null
    imageFile.value = null
    removeImageRequested.value = false
    clearLocalPreview()
    notify.ok('Product catalog record saved')
    await loadData()
  } catch (error) {
    formError.value = error instanceof Error ? error.message : 'The product could not be saved.'
    if (error instanceof ApiError && [401, 403, 404, 409, 413, 422].includes(error.status)) {
      formError.value = error.message
    }
  } finally {
    formBusy.value = false
  }
}

async function remove(item: ProductCatalogItem) {
  const result = await confirm({
    title: `Delete ${item.name}?`,
    message: 'This permanently removes the platform catalog record and its association with the image.',
    confirmLabel: 'Delete product',
    tone: 'danger',
  })
  if (!result.ok) return
  try {
    await auth.call((token) => deleteProductCatalogItem(token, item.id))
    selectedIds.value = selectedIds.value.filter((id) => id !== item.id)
    notify.ok(`${item.name} deleted`)
    await loadData()
  } catch (error) {
    notify.error(error)
  }
}
</script>

<template>
  <div>
    <AdminPageHeader title="Product Catalog" description="Platform-wide product image library for catalog records, codes, keywords and visibility.">
      <button type="button" class="btn-primary h-10" @click="openEdit('new')">
        <AppIcon name="plus" :size="17" />
        Add product
      </button>
    </AdminPageHeader>

    <div class="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div class="card flex items-center gap-3 p-4">
        <span class="grid size-10 place-items-center rounded-xl bg-hela-green-50 text-hela-green"><AppIcon name="package" :size="19" /></span>
        <span><b class="block text-xl text-ink">{{ summary.totalRecords }}</b><span class="text-xs text-muted">Catalog records</span></span>
      </div>
      <div class="card flex items-center gap-3 p-4">
        <span class="grid size-10 place-items-center rounded-xl bg-[#FFF4D6] text-[#8A6500]"><AppIcon name="eye" :size="19" /></span>
        <span><b class="block text-xl text-ink">{{ summary.activeRecords }}</b><span class="text-xs text-muted">Active products</span></span>
      </div>
      <div class="card flex items-center gap-3 p-4">
        <span class="grid size-10 place-items-center rounded-xl bg-[#F1F1EF] text-[#55595C]"><AppIcon name="eye-off" :size="19" /></span>
        <span><b class="block text-xl text-ink">{{ summary.inactiveRecords }}</b><span class="text-xs text-muted">Inactive products</span></span>
      </div>
      <div class="card flex items-center gap-3 p-4">
        <span class="grid size-10 place-items-center rounded-xl bg-[#EDF3FF] text-[#3567A8]"><AppIcon name="list" :size="19" /></span>
        <span><b class="block text-xl text-ink">{{ summary.uniqueImageRecords }}</b><span class="text-xs text-muted">Unique image records</span></span>
      </div>
    </div>

    <AdminDataTable
      :rows="items"
      :columns="columns"
      row-key="id"
      :loading="loading"
      :server-side="true"
      :current-page="page"
      :total-count="totalCount"
      :page-size="pageSize"
      search-placeholder="Search image ID, code, name or keywords…"
      empty-text="No catalog products match these filters."
      @search-change="onSearchChange"
      @page-change="onPageChange"
    >
      <template #toolbar>
        <select v-model="categoryFilter" class="field w-auto" aria-label="Filter by category">
          <option value="">All categories</option>
          <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
        </select>
        <select v-model="statusFilter" class="field w-auto" aria-label="Filter by status">
          <option value="all">All statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        <select v-model="sortBy" class="field w-auto" aria-label="Sort products">
          <option value="name">Name</option>
          <option value="code">Code</option>
          <option value="createdAt">Date created</option>
          <option value="updatedAt">Date updated</option>
          <option value="categoryId">Category</option>
        </select>
        <button type="button" class="btn-ghost h-10 px-3 text-xs" :aria-label="descending ? 'Sort ascending' : 'Sort descending'" @click="descending = !descending">
          {{ descending ? 'Newest / Z–A' : 'Oldest / A–Z' }}
        </button>
        <button type="button" class="btn-ghost h-10 px-3 text-xs" :disabled="saving || !items.length" @click="togglePageSelection">
          {{ items.length && items.every((item) => selectedIds.includes(item.id)) ? 'Clear page' : 'Select page' }}
        </button>
        <button v-if="selectedIds.length" type="button" class="btn-ghost h-10 px-3 text-xs" :disabled="saving" @click="bulkStatus(true)">
          Activate ({{ selectedIds.length }})
        </button>
        <button v-if="selectedIds.length" type="button" class="btn-ghost h-10 px-3 text-xs" :disabled="saving" @click="bulkStatus(false)">
          Deactivate
        </button>
      </template>

      <template #cell-select="{ row }">
        <input v-model="selectedIds" type="checkbox" :value="row.id" :aria-label="`Select ${row.name}`" class="size-4 accent-[#174D38]">
      </template>

      <template #cell-image="{ row }">
        <div class="grid size-14 place-items-center overflow-hidden rounded-xl bg-cream ring-1 ring-line">
          <img v-if="imageUrls[row.id]?.thumbnail" :src="imageUrls[row.id]?.thumbnail" :alt="row.name" class="size-full object-contain p-1" loading="lazy">
          <AppIcon v-else name="package" :size="21" class="text-muted" />
        </div>
      </template>

      <template #cell-imageId="{ row }">
        <code class="rounded-md bg-cream px-2 py-1 text-xs font-bold text-ink">{{ row.imageId || '—' }}</code>
      </template>

      <template #cell-code="{ row }">
        <code class="text-xs font-bold text-[#3567A8]">{{ row.code }}</code>
      </template>

      <template #cell-name="{ row }">
        <span class="min-w-36 font-bold text-ink">{{ row.name }}</span>
      </template>

      <template #cell-categoryId="{ row }">
        <span class="text-muted">{{ categoryLabel(row.categoryId) }}</span>
      </template>

      <template #cell-keywords="{ row }">
        <div class="flex max-w-72 flex-wrap gap-1">
          <span v-for="keyword in row.keywords.slice(0, 4)" :key="keyword" class="rounded-md bg-cream px-1.5 py-0.5 text-[0.68rem] font-semibold text-muted">{{ keyword }}</span>
          <span v-if="row.keywords.length > 4" class="text-[0.68rem] font-semibold text-muted">+{{ row.keywords.length - 4 }}</span>
        </div>
      </template>

      <template #cell-active="{ row }">
        <div class="flex items-center justify-center">
          <button
            type="button"
            role="switch"
            :aria-checked="row.active"
            :aria-label="`${row.active ? 'Deactivate' : 'Activate'} ${row.name}`"
            class="relative h-6 w-11 rounded-full transition"
            :class="row.active ? 'bg-hela-green' : 'bg-[#C9CDC7]'"
            @click="toggleStatus(row)"
          >
            <span class="absolute top-0.5 size-5 rounded-full bg-white shadow transition" :class="row.active ? 'left-[22px]' : 'left-0.5'" />
          </button>
        </div>
      </template>

      <template #cell-actions="{ row }">
        <div class="flex justify-end gap-1">
          <button type="button" class="btn-ghost h-8 px-2.5 text-xs" :aria-label="`Edit ${row.name}`" @click="openEdit(row)">
            <AppIcon name="edit" :size="14" />Edit
          </button>
          <button type="button" class="grid size-8 place-items-center rounded-lg text-[#8A2E2E] hover:bg-[#FBEAEA]" :aria-label="`Delete ${row.name}`" @click="remove(row)">
            <AppIcon name="trash" :size="15" />
          </button>
        </div>
      </template>
    </AdminDataTable>

    <AdminModal :open="editing !== null" :title="editing === 'new' ? 'Add catalog product' : 'Edit catalog product'" :description="editing === 'new' ? 'Create a platform catalog record.' : 'Update the product record and image library entry.'" size="lg" @close="closeEditor">
      <div class="grid gap-5 md:grid-cols-[12rem_1fr]">
        <div>
          <p class="mb-2 text-xs font-bold text-ink">Product image</p>
          <div class="grid aspect-square place-items-center overflow-hidden rounded-2xl border border-dashed border-line bg-cream">
            <img v-if="formImageUrl" :src="formImageUrl" alt="Product image preview" class="size-full object-contain p-2">
            <div v-else class="text-center text-muted">
              <AppIcon name="package" :size="28" class="mx-auto mb-2" />
              <span class="text-xs">No image selected</span>
            </div>
          </div>
          <label class="btn-ghost mt-2 h-9 w-full cursor-pointer justify-center text-xs">
            <AppIcon name="plus" :size="15" />{{ formImageUrl ? 'Replace image' : 'Choose image' }}
            <input type="file" accept="image/png,image/jpeg,image/webp" class="hidden" @change="chooseImage">
          </label>
          <button
            v-if="hasExistingImage || imageFile"
            type="button"
            class="mt-1 h-8 w-full rounded-lg text-xs font-semibold text-[#8A2E2E] hover:bg-[#FBEAEA]"
            @click="removeImage"
          >
            Remove image
          </button>
        </div>

        <div class="grid gap-3">
          <label class="block">
            <span class="mb-1 block text-xs font-semibold text-ink">Product name <span aria-hidden="true">*</span></span>
            <input v-model="form.name" class="field" data-autofocus autocomplete="off" placeholder="Product name">
          </label>
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="block">
              <span class="mb-1 block text-xs font-semibold text-ink">Product code <span aria-hidden="true">*</span></span>
              <input v-model="form.code" class="field" autocomplete="off" placeholder="SKU-...">
            </label>
            <label class="block">
              <span class="mb-1 block text-xs font-semibold text-ink">Brand <span aria-hidden="true">*</span></span>
              <input v-model="form.brand" class="field" autocomplete="off" placeholder="Brand name">
            </label>
          </div>
          <label class="block">
            <span class="mb-1 block text-xs font-semibold text-ink">Image ID</span>
            <input :value="imageIdPreview" class="field font-mono" readonly disabled aria-describedby="image-id-hint">
            <span id="image-id-hint" class="mt-1 block text-[0.68rem] text-muted">{{ editing === 'new' ? 'Generated when you add the product: Brand_<system id>. It can’t be edited.' : 'Set when the product was created; it doesn’t change if the brand changes.' }}</span>
          </label>
          <label class="block">
            <span class="mb-1 block text-xs font-semibold text-ink">Category <span aria-hidden="true">*</span></span>
            <select v-model="form.categoryId" class="field">
              <option value="" disabled>Select a category</option>
              <option v-for="category in categories" :key="category.id" :value="category.id">{{ category.name }}</option>
            </select>
          </label>
          <label class="block">
            <span class="mb-1 block text-xs font-semibold text-ink">Keywords</span>
            <textarea v-model="form.keywords" class="field min-h-20 resize-y" placeholder="milk, dairy, fresh"></textarea>
            <span class="mt-1 block text-[0.68rem] text-muted">Separate keywords with commas.</span>
          </label>
          <label class="flex items-center justify-between rounded-xl border border-line px-3 py-2.5">
            <span>
              <b class="block text-sm text-ink">Active</b>
              <span class="text-xs text-muted">Show this catalog record as available.</span>
            </span>
            <input v-model="form.active" type="checkbox" class="size-4 accent-[#174D38]">
          </label>
        </div>
      </div>
      <p v-if="formError" class="mt-3 rounded-xl bg-[#FBEAEA] px-3 py-2 text-sm text-[#8A2E2E]" role="alert">{{ formError }}</p>

      <template #footer>
        <button type="button" class="btn-ghost h-9" :disabled="formBusy" @click="closeEditor">Cancel</button>
        <button type="button" class="btn-primary h-9" :disabled="formBusy" @click="save">
          {{ formBusy ? 'Saving…' : editing === 'new' ? 'Add to catalog' : 'Save changes' }}
        </button>
      </template>
    </AdminModal>
  </div>
</template>
