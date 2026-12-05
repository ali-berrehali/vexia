import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_SETTINGS,
  SETTINGS_STORAGE_KEY,
  loadSettings,
  resetSettings,
  saveSettings,
  validateSettings,
} from './settings'

describe('settings', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    localStorage.clear()
  })

  it('loads the defaults when nothing is stored', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS.refundApprovalLimitCents).toBe(0)
    expect(DEFAULT_SETTINGS.requireApprovalForCancellation).toBe(true)
    expect(DEFAULT_SETTINGS.escalateOnUngrounded).toBe(false)
  })

  it('round-trips a saved settings object', () => {
    const saved = {
      ...DEFAULT_SETTINGS,
      workspaceName: 'Acme support',
      modelProvider: 'remote' as const,
      refundApprovalLimitCents: 15000,
      escalateOnUngrounded: true,
    }
    saveSettings(saved)
    expect(loadSettings()).toEqual(saved)
  })

  it('falls back to defaults for malformed stored JSON', () => {
    localStorage.setItem(SETTINGS_STORAGE_KEY, 'not json {')
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
  })

  it('falls back to defaults field by field for bad values', () => {
    localStorage.setItem(
      SETTINGS_STORAGE_KEY,
      JSON.stringify({
        workspaceName: '   ',
        modelProvider: 'remote',
        modelBaseUrl: 'not a url',
        refundApprovalLimitCents: -50,
        requireApprovalForCancellation: 'yes',
        escalateOnUngrounded: true,
      }),
    )
    const loaded = loadSettings()
    expect(loaded.workspaceName).toBe(DEFAULT_SETTINGS.workspaceName)
    expect(loaded.modelProvider).toBe('remote')
    expect(loaded.modelBaseUrl).toBe(DEFAULT_SETTINGS.modelBaseUrl)
    expect(loaded.refundApprovalLimitCents).toBe(0)
    expect(loaded.requireApprovalForCancellation).toBe(true)
    expect(loaded.escalateOnUngrounded).toBe(true)
  })

  it('validates each field', () => {
    expect(validateSettings({ ...DEFAULT_SETTINGS })).toEqual({})
    expect(validateSettings({ workspaceName: '' }).workspaceName).toMatch(/required/)
    expect(validateSettings({ workspaceName: 'x'.repeat(81) }).workspaceName).toMatch(/80/)
    expect(validateSettings({ modelProvider: 'bogus' as never }).modelProvider).toMatch(/Choose/)
    expect(validateSettings({ modelBaseUrl: 'notaurl' }).modelBaseUrl).toMatch(/valid base URL/)
    expect(validateSettings({ modelName: '' }).modelName).toMatch(/required/)
    expect(validateSettings({ refundApprovalLimitCents: -1 }).refundApprovalLimitCents).toMatch(/\$0 or more/)
    expect(validateSettings({ refundApprovalLimitCents: 100001 }).refundApprovalLimitCents).toMatch(/\$1,000/)
    expect(validateSettings({ refundApprovalLimitCents: 12.5 }).refundApprovalLimitCents).toMatch(/whole-dollar/)
    expect(validateSettings({ requireApprovalForCancellation: 'yes' as never }).requireApprovalForCancellation).toMatch(/Choose yes or no/)
    expect(validateSettings({ escalateOnUngrounded: 1 as never }).escalateOnUngrounded).toMatch(/Choose yes or no/)
  })

  it('resets to the defaults', () => {
    saveSettings({ ...DEFAULT_SETTINGS, workspaceName: 'Changed' })
    resetSettings()
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS)
    expect(localStorage.getItem(SETTINGS_STORAGE_KEY)).toBeNull()
  })

  it('saveSettings says whether the write landed', () => {
    expect(saveSettings({ ...DEFAULT_SETTINGS })).toBe(true)
    const realSetItem = Storage.prototype.setItem
    Storage.prototype.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    try {
      expect(saveSettings({ ...DEFAULT_SETTINGS })).toBe(false)
    } finally {
      Storage.prototype.setItem = realSetItem
    }
  })
})
