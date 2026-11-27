import { fdate } from '~/lib/finance/format'
import { fyLabel, presetRange, previousRange, PRESETS, today, type DayRange, type PresetId } from '~/lib/finance/dates'

/**
 * The finance portal's global reporting period, shared by the top-bar period selector,
 * the dashboard's date chips and every module page. Comparisons use the previous equivalent period.
 */
const preset = ref<PresetId>('month')
const custom = ref<DayRange>({ from: '', to: '' })

export function useFinanceFilters() {
  const range = computed<DayRange>(() => {
    if (preset.value === 'custom' && custom.value.from && custom.value.to) {
      const [from, to] = custom.value.from <= custom.value.to ? [custom.value.from, custom.value.to] : [custom.value.to, custom.value.from]
      return { from, to }
    }
    return presetRange(preset.value === 'custom' ? 'month' : preset.value)
  })
  const previous = computed(() => previousRange(range.value, preset.value))
  const label = computed(() => {
    const p = [...PRESETS, { id: 'fy', label: `FY ${fyLabel(today())}` }, { id: 'lastFy', label: 'Last financial year' }].find((x) => x.id === preset.value)
    return preset.value === 'custom' ? `${fdate(range.value.from)} – ${fdate(range.value.to)}` : p?.label ?? ''
  })
  const rangeText = computed(() => (range.value.from === range.value.to ? fdate(range.value.from) : `${fdate(range.value.from)} – ${fdate(range.value.to)}`))
  const previousText = computed(() => (previous.value.from === previous.value.to ? fdate(previous.value.from) : `${fdate(previous.value.from)} – ${fdate(previous.value.to)}`))

  function setPreset(id: PresetId) {
    if (id === 'custom' && !custom.value.from) custom.value = { ...range.value }
    preset.value = id
  }
  function setCustom(from: string, to: string) {
    custom.value = { from, to }
    preset.value = 'custom'
  }
  return { preset, custom, range, previous, label, rangeText, previousText, setPreset, setCustom }
}
