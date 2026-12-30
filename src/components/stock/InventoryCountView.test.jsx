/**
 * @vitest-environment jsdom
 * P8.16.27 / P8.16.28 — Inventory Count home hydration + completion actions.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { formatVenueDateTime } from '../../lib/timeFormatUtils'
import { InventoryCountView, clearInventoryCountHomeCacheForTests } from './InventoryCountView'

const listHomeSessionsMock = vi.fn()
const getSessionMock = vi.fn()
const previewFinishMock = vi.fn()
const postFinishMock = vi.fn()
const cancelSessionMock = vi.fn()
const deleteSessionMock = vi.fn()
const getPostedReviewMock = vi.fn()
const useAuthMock = vi.fn()

vi.mock('../../context/AuthContext', () => ({
  useAuth: () => useAuthMock(),
}))

vi.mock('../../services/inventoryCountService', () => ({
  listInventoryCountHomeSessions: (...args) => listHomeSessionsMock(...args),
  getInventoryCountSession: (...args) => getSessionMock(...args),
  previewInventoryCountFinish: (...args) => previewFinishMock(...args),
  postInventoryCountFinish: (...args) => postFinishMock(...args),
  cancelInventoryCountSession: (...args) => cancelSessionMock(...args),
  deleteInventoryCountSession: (...args) => deleteSessionMock(...args),
  getInventoryCountPostedReview: (...args) => getPostedReviewMock(...args),
  createInventoryCountSession: vi.fn(),
  buildInventoryCountSnapshot: vi.fn(),
  getInventoryCountSessionLocations: vi.fn(async () => []),
  getInventoryCountSessionItems: vi.fn(async () => []),
}))

vi.mock('./InventoryCountWizard', () => ({
  InventoryCountWizard: () => null,
}))

vi.mock('./InventoryCountSessionWorkspace', () => ({
  InventoryCountSessionWorkspace: ({ sessionId }) => createElement(
    'div',
    { className: 'inventory-count-session', 'data-session-id': sessionId },
    'Inventory Count Session',
  ),
}))

vi.mock('./InventoryCountPostedReview', () => ({
  InventoryCountPostedReview: ({ sessionId, onClose, onSuggestCorrection, notice }) => createElement(
    'div',
    { className: 'inventory-count-posted-review', 'data-session-id': sessionId },
    createElement('button', { type: 'button', onClick: onClose }, 'Back'),
    createElement('button', { type: 'button', onClick: onSuggestCorrection }, 'Suggest Correction'),
    notice ? createElement('div', { role: 'status' }, notice) : null,
    'Posted Count Review',
  ),
}))

vi.mock('./InventoryCountCorrectionReview', () => ({
  InventoryCountCorrectionReview: ({ sessionId, onCancel, onApplied }) => createElement(
    'div',
    { className: 'inventory-count-correction-review', 'data-session-id': sessionId },
    createElement('button', { type: 'button', onClick: onCancel }, 'Cancel'),
    createElement('button', {
      type: 'button',
      onClick: () => onApplied?.({ message: 'Inventory count corrections applied successfully.' }),
    }, 'Apply Corrections'),
    'Correction Review Workspace',
  ),
}))

function render(ui) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(ui)
  })
  return {
    container,
    cleanup: () => {
      act(() => root.unmount())
      container.remove()
    },
  }
}

async function flush() {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

function getButtonByText(root, text) {
  return Array.from(root.querySelectorAll('button')).find((button) => button.textContent === text)
}

function sessionFixture(overrides = {}) {
  return {
    id: 'session-1',
    workspaceId: 'workspace-test-id',
    status: 'in_progress',
    statusLabel: 'In progress',
    countType: 'quick',
    countTypeLabel: 'Quick Count',
    startedBy: 'user-1',
    startedAt: '2026-07-21T10:00:00.000Z',
    updatedAt: '2026-07-21T11:00:00.000Z',
    operatorName: 'Alex Manager',
    locations: ['Main Storage', 'Bar'],
    completedLocations: 1,
    totalLocations: 2,
    ...overrides,
  }
}

beforeEach(() => {
  clearInventoryCountHomeCacheForTests()
  useAuthMock.mockReturnValue({
    workspace: { id: 'workspace-test-id', name: 'Test Workspace' },
  })
  listHomeSessionsMock.mockReset()
  getSessionMock.mockReset()
  previewFinishMock.mockReset()
  postFinishMock.mockReset()
  cancelSessionMock.mockReset()
  deleteSessionMock.mockReset()
  getPostedReviewMock.mockReset()
  listHomeSessionsMock.mockResolvedValue({
    active: [],
    paused: [],
    recent: [],
  })
  getSessionMock.mockResolvedValue(sessionFixture({ id: 'session-1' }))
  previewFinishMock.mockResolvedValue({ canPost: true })
  postFinishMock.mockResolvedValue({
    sessionId: 'complete-1',
    workspaceId: 'workspace-test-id',
    status: 'posted',
    message: 'Inventory count posted successfully.',
  })
  cancelSessionMock.mockResolvedValue({
    id: 'complete-1',
    status: 'cancelled',
  })
  deleteSessionMock.mockResolvedValue({
    id: 'session-1',
    workspaceId: 'workspace-test-id',
    deleted: true,
  })
  getPostedReviewMock.mockResolvedValue({
    session: sessionFixture({ id: 'posted-1', status: 'posted', statusLabel: 'Posted' }),
    locations: [],
    items: [],
    summary: {
      totalLines: 0,
      countedLines: 0,
      skippedLines: 0,
      pendingLines: 0,
      changedItems: 0,
      unchangedItems: 0,
      positiveVariances: 0,
      negativeVariances: 0,
    },
  })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  document.body.innerHTML = ''
  vi.clearAllMocks()
  window.confirm?.mockRestore?.()
})

describe('InventoryCountView live home hydration (P8.16.27)', () => {
  it('shows empty states only after a confirmed empty dataset', async () => {
    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    expect(listHomeSessionsMock).toHaveBeenCalledWith({ workspaceId: 'workspace-test-id' })
    expect(container.textContent).toContain('No active counts.')
    expect(container.querySelector('.inventory-count-quiet-empty')).toBeTruthy()
    expect(container.textContent).toContain('No completed counts yet.')
    expect(container.querySelector('.inventory-count-session-card')).toBeNull()

    cleanup()
  })

  it('renders active, paused, and posted sessions with status mapping', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [
        sessionFixture({
          id: 'active-1',
          status: 'in_progress',
          statusLabel: 'In progress',
          countTypeLabel: 'Quick Count',
          progressLabel: '1 / 8 items counted',
        }),
        sessionFixture({
          id: 'complete-1',
          status: 'counting_complete',
          statusLabel: 'Counting complete',
          countTypeLabel: 'New Count',
          progressLabel: 'All locations completed · Waiting for Finish',
        }),
      ],
      paused: [
        sessionFixture({
          id: 'paused-1',
          status: 'paused',
          statusLabel: 'Paused',
          countTypeLabel: 'Partial Count',
          progressLabel: '0 / 2 items counted',
        }),
      ],
      recent: [
        sessionFixture({
          id: 'posted-1',
          status: 'posted',
          statusLabel: 'Posted',
          countTypeLabel: 'Emergency Count',
          postedAt: '2026-07-22T12:00:00.000Z',
          progressLabel: '8 / 8 items counted',
        }),
      ],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    expect(container.textContent).toContain('Quick Count')
    expect(container.textContent).toContain('Counting complete')
    expect(container.textContent).toContain('Paused')
    expect(container.textContent).toContain('Posted')
    expect(container.textContent).toContain('1 / 8 items counted')
    expect(container.textContent).toContain('All locations completed · Waiting for Finish')
    expect(container.textContent).toContain('0 / 2 items counted')
    expect(container.querySelectorAll('.inventory-count-session-card')).toHaveLength(4)

    cleanup()
  })

  it('shows a staff shelf count as waiting for the manager to post', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [
        sessionFixture({
          id: 'shelf-1',
          status: 'counting_complete',
          statusLabel: 'Counting complete',
          countType: 'partial',
          countTypeLabel: 'Partial Count',
          note: 'Staff shelf count',
          locations: ['Back bar'],
          progressLabel: '1 / 1 locations',
        }),
      ],
      paused: [],
      recent: [],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    expect(container.textContent).toContain('Staff shelf count')
    expect(container.textContent).toContain('Waiting for a manager to post. Stock is unchanged.')
    expect(container.textContent).toContain('Back bar')
    expect(getButtonByText(container, 'Post Count')).toBeTruthy()
    expect(container.textContent).not.toContain('Partial Count')

    cleanup()
  })

  it('opens an active session through the existing workspace flow', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [sessionFixture({ id: 'active-open' })],
      paused: [],
      recent: [],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      container.querySelector('.inventory-count-session-card')?.click()
    })

    expect(container.querySelector('.inventory-count-session')?.getAttribute('data-session-id'))
      .toBe('active-open')

    cleanup()
  })

  it('opens posted Recent cards into historical review', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [],
      paused: [],
      recent: [sessionFixture({ id: 'posted-1', status: 'posted', statusLabel: 'Posted' })],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    const card = container.querySelector('.inventory-count-session-card')
    expect(card?.className).not.toContain('is-readonly')
    expect(card?.getAttribute('data-inventory-count-card-openable')).toBe('true')
    expect(card?.getAttribute('role')).toBe('button')

    await act(async () => {
      card?.click()
    })

    expect(container.querySelector('.inventory-count-session')).toBeNull()
    expect(container.querySelector('.inventory-count-posted-review')?.getAttribute('data-session-id'))
      .toBe('posted-1')
    expect(previewFinishMock).not.toHaveBeenCalled()

    cleanup()
  })

  it('posted cards omit delete and open historical review on card activation', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [],
      paused: [],
      recent: [sessionFixture({ id: 'posted-1', status: 'posted', statusLabel: 'Posted' })],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    expect(container.querySelector('.inventory-count-session-delete-btn')).toBeNull()

    const postedCard = container.querySelector('.inventory-count-session-card')
    await act(async () => {
      postedCard?.click()
    })

    expect(container.querySelector('.inventory-count-posted-review')?.getAttribute('data-session-id'))
      .toBe('posted-1')
    expect(container.querySelector('[aria-labelledby="inventory-count-delete-title"]')).toBeNull()
    expect(previewFinishMock).not.toHaveBeenCalled()

    cleanup()
  })
})

describe('InventoryCountView completion actions (P8.16.28)', () => {
  it('shows Review, Post Count, and Cancel Count for counting_complete', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [
        sessionFixture({
          id: 'complete-1',
          status: 'counting_complete',
          statusLabel: 'Counting complete',
          countTypeLabel: 'New Count',
        }),
      ],
      paused: [],
      recent: [],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    expect(getButtonByText(container, 'Review')).toBeTruthy()
    expect(getButtonByText(container, 'Post Count')).toBeTruthy()
    expect(getButtonByText(container, 'Cancel Count')).toBeTruthy()

    cleanup()
  })

  it('Review opens the existing workspace', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [
        sessionFixture({
          id: 'complete-review',
          status: 'counting_complete',
          statusLabel: 'Counting complete',
        }),
      ],
      paused: [],
      recent: [],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      getButtonByText(container, 'Review')?.click()
    })

    expect(container.querySelector('.inventory-count-session')?.getAttribute('data-session-id'))
      .toBe('complete-review')

    cleanup()
  })

  it('Post refreshes Home and moves the session to Recent', async () => {
    listHomeSessionsMock
      .mockResolvedValueOnce({
        active: [
          sessionFixture({
            id: 'complete-1',
            status: 'counting_complete',
            statusLabel: 'Counting complete',
            countTypeLabel: 'New Count',
          }),
        ],
        paused: [],
        recent: [],
      })
      .mockResolvedValueOnce({
        active: [],
        paused: [],
        recent: [
          sessionFixture({
            id: 'complete-1',
            status: 'posted',
            statusLabel: 'Posted',
            countTypeLabel: 'New Count',
          }),
        ],
      })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      getButtonByText(container, 'Post Count')?.click()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(previewFinishMock).toHaveBeenCalledWith({
      workspaceId: 'workspace-test-id',
      sessionId: 'complete-1',
    })
    expect(postFinishMock).toHaveBeenCalledWith({
      workspaceId: 'workspace-test-id',
      sessionId: 'complete-1',
    })
    expect(listHomeSessionsMock).toHaveBeenCalledTimes(2)
    expect(container.textContent).toContain('Posted')
    expect(container.textContent).toContain('No active counts.')
    expect(container.textContent).toContain('Inventory count posted successfully.')
    expect(getButtonByText(container, 'Post Count')).toBeFalsy()

    cleanup()
  })

  it('Cancel refreshes Home and removes the session from Active and Recent', async () => {
    listHomeSessionsMock
      .mockResolvedValueOnce({
        active: [
          sessionFixture({
            id: 'complete-1',
            status: 'counting_complete',
            statusLabel: 'Counting complete',
          }),
        ],
        paused: [],
        recent: [],
      })
      .mockResolvedValueOnce({
        active: [],
        paused: [],
        recent: [],
      })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      getButtonByText(container, 'Cancel Count')?.click()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(window.confirm).toHaveBeenCalled()
    expect(cancelSessionMock).toHaveBeenCalledWith({
      workspaceId: 'workspace-test-id',
      sessionId: 'complete-1',
    })
    expect(listHomeSessionsMock).toHaveBeenCalledTimes(2)
    expect(container.textContent).toContain('No active counts.')
    expect(container.textContent).toContain('No completed counts yet.')
    expect(container.textContent).toContain('Inventory count cancelled.')
    expect(container.textContent).not.toContain('Counting complete')

    cleanup()
  })

  it('does not cancel when confirmation is declined', async () => {
    window.confirm.mockReturnValueOnce(false)
    listHomeSessionsMock.mockResolvedValue({
      active: [
        sessionFixture({
          id: 'complete-1',
          status: 'counting_complete',
          statusLabel: 'Counting complete',
        }),
      ],
      paused: [],
      recent: [],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      getButtonByText(container, 'Cancel Count')?.click()
    })

    expect(cancelSessionMock).not.toHaveBeenCalled()
    expect(listHomeSessionsMock).toHaveBeenCalledTimes(1)
    expect(container.textContent).toContain('Counting complete')

    cleanup()
  })
})

describe('InventoryCountView deep link open (P8.16.30)', () => {
  it('opens the exact session workspace from initialOpenSessionId', async () => {
    const onApplied = vi.fn()
    getSessionMock.mockResolvedValue(sessionFixture({
      id: 'deep-link-session',
      status: 'in_progress',
      workspaceId: 'workspace-test-id',
    }))

    const { container, cleanup } = render(createElement(InventoryCountView, {
      initialOpenSessionId: 'deep-link-session',
      onInitialOpenSessionApplied: onApplied,
    }))

    await flush()
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(onApplied).toHaveBeenCalled()
    expect(getSessionMock).toHaveBeenCalledWith({
      workspaceId: 'workspace-test-id',
      sessionId: 'deep-link-session',
    })
    expect(container.querySelector('.inventory-count-session')?.getAttribute('data-session-id'))
      .toBe('deep-link-session')
    expect(container.querySelector('.inventory-count-page')).toBeNull()

    cleanup()
  })

  it('falls back to Inventory Count home with a notice when the session is missing', async () => {
    const onApplied = vi.fn()
    getSessionMock.mockRejectedValue(new Error('Inventory count session was not found.'))

    const { container, cleanup } = render(createElement(InventoryCountView, {
      initialOpenSessionId: 'missing-session',
      onInitialOpenSessionApplied: onApplied,
    }))

    await flush()
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(onApplied).toHaveBeenCalled()
    expect(container.querySelector('.inventory-count-session')).toBeNull()
    expect(container.querySelector('.inventory-count-page')).toBeTruthy()
    expect(container.textContent).toContain(
      'That inventory count could not be found. It may already be closed.',
    )

    cleanup()
  })

  it('opens linked posted sessions into historical review', async () => {
    getSessionMock.mockResolvedValue(sessionFixture({
      id: 'posted-session',
      status: 'posted',
      statusLabel: 'Posted',
    }))

    const { container, cleanup } = render(createElement(InventoryCountView, {
      initialOpenSessionId: 'posted-session',
      onInitialOpenSessionApplied: vi.fn(),
    }))

    await flush()
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(container.querySelector('.inventory-count-session')).toBeNull()
    expect(container.querySelector('.inventory-count-posted-review')?.getAttribute('data-session-id'))
      .toBe('posted-session')
    expect(container.textContent).not.toContain('That inventory count is no longer open.')
    expect(previewFinishMock).not.toHaveBeenCalled()

    cleanup()
  })

  it('returns from posted review to Inventory Count home', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [],
      paused: [],
      recent: [sessionFixture({ id: 'posted-1', status: 'posted', statusLabel: 'Posted' })],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      container.querySelector('.inventory-count-session-card')?.click()
    })

    expect(container.querySelector('.inventory-count-posted-review')).toBeTruthy()

    await act(async () => {
      getButtonByText(container, 'Back')?.click()
      await Promise.resolve()
    })

    expect(container.querySelector('.inventory-count-posted-review')).toBeNull()
    expect(container.querySelector('.inventory-count-page')).toBeTruthy()

    cleanup()
  })

  it('Suggest Correction opens correction workspace and Cancel returns to posted review', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [],
      paused: [],
      recent: [sessionFixture({ id: 'posted-1', status: 'posted', statusLabel: 'Posted' })],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      container.querySelector('.inventory-count-session-card')?.click()
    })

    await act(async () => {
      getButtonByText(container, 'Suggest Correction')?.click()
    })

    expect(container.querySelector('.inventory-count-posted-review')).toBeNull()
    expect(container.querySelector('.inventory-count-correction-review')?.getAttribute('data-session-id'))
      .toBe('posted-1')
    expect(previewFinishMock).not.toHaveBeenCalled()

    await act(async () => {
      getButtonByText(container, 'Cancel')?.click()
    })

    expect(container.querySelector('.inventory-count-correction-review')).toBeNull()
    expect(container.querySelector('.inventory-count-posted-review')?.getAttribute('data-session-id'))
      .toBe('posted-1')

    cleanup()
  })

  it('Apply Corrections returns to posted review with success notice', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [],
      paused: [],
      recent: [sessionFixture({ id: 'posted-1', status: 'posted', statusLabel: 'Posted' })],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      container.querySelector('.inventory-count-session-card')?.click()
    })
    await act(async () => {
      getButtonByText(container, 'Suggest Correction')?.click()
    })
    await act(async () => {
      getButtonByText(container, 'Apply Corrections')?.click()
    })

    expect(container.querySelector('.inventory-count-correction-review')).toBeNull()
    expect(container.querySelector('.inventory-count-posted-review')).toBeTruthy()
    expect(container.textContent).toContain('Inventory count corrections applied successfully.')

    cleanup()
  })
})

describe('InventoryCountView delete session (P8.20.3 / P8.22.1)', () => {
  it('shows delete on non-posted cards and hides delete on posted cards', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [
        sessionFixture({ id: 'active-1', status: 'in_progress', statusLabel: 'In progress' }),
        sessionFixture({ id: 'complete-1', status: 'counting_complete', statusLabel: 'Counting complete' }),
      ],
      paused: [sessionFixture({ id: 'paused-1', status: 'paused', statusLabel: 'Paused' })],
      recent: [sessionFixture({ id: 'posted-1', status: 'posted', statusLabel: 'Posted' })],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    const deleteButtons = container.querySelectorAll('.inventory-count-session-delete-btn')
    expect(deleteButtons).toHaveLength(3)

    const postedCard = Array.from(container.querySelectorAll('.inventory-count-session-card'))
      .find((card) => card.textContent.includes('Posted') && card.textContent.includes('Quick Count'))
    expect(postedCard?.querySelector('.inventory-count-session-delete-btn')).toBeNull()

    await act(async () => {
      deleteButtons[0].click()
    })

    expect(container.querySelector('.inventory-count-session')).toBeNull()
    expect(container.querySelector('[aria-labelledby="inventory-count-delete-title"]')).toBeTruthy()
    expect(container.textContent).toContain('Delete Inventory Count?')
    expect(container.textContent).toContain('This action cannot be undone.')
    expect(deleteSessionMock).not.toHaveBeenCalled()

    cleanup()
  })

  it('deletes only after confirmation and refreshes home', async () => {
    listHomeSessionsMock
      .mockResolvedValueOnce({
        active: [sessionFixture({ id: 'active-1', status: 'in_progress', statusLabel: 'In progress' })],
        paused: [],
        recent: [],
      })
      .mockResolvedValueOnce({
        active: [],
        paused: [],
        recent: [],
      })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      container.querySelector('.inventory-count-session-delete-btn')?.click()
    })

    await act(async () => {
      getButtonByText(container, 'Delete Count')?.click()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(deleteSessionMock).toHaveBeenCalledWith({
      workspaceId: 'workspace-test-id',
      sessionId: 'active-1',
    })
    expect(container.textContent).toContain('Inventory count deleted.')
    expect(container.querySelector('[aria-labelledby="inventory-count-delete-title"]')).toBeNull()
    expect(listHomeSessionsMock).toHaveBeenCalledTimes(2)

    cleanup()
  })

  it('Cancel closes the delete dialog without calling delete', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [sessionFixture({ id: 'active-1' })],
      paused: [],
      recent: [],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    await act(async () => {
      container.querySelector('.inventory-count-session-delete-btn')?.click()
    })

    const dialog = container.querySelector('[aria-labelledby="inventory-count-delete-title"]')
    await act(async () => {
      Array.from(dialog.querySelectorAll('button'))
        .find((button) => button.textContent === 'Cancel')
        ?.click()
    })

    expect(deleteSessionMock).not.toHaveBeenCalled()
    expect(container.querySelector('[aria-labelledby="inventory-count-delete-title"]')).toBeNull()

    cleanup()
  })

  it('does not remove home cards when delete is rejected with the posted-forbid message', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [sessionFixture({ id: 'active-1', status: 'in_progress', statusLabel: 'In progress' })],
      paused: [],
      recent: [sessionFixture({ id: 'posted-1', status: 'posted', statusLabel: 'Posted' })],
    })
    deleteSessionMock.mockRejectedValueOnce(
      new Error('This inventory count has already been posted and cannot be deleted. You can correct it, or reverse it once that feature becomes available.'),
    )

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    expect(container.querySelectorAll('.inventory-count-session-delete-btn')).toHaveLength(1)
    expect(container.textContent).toContain('Posted')

    await act(async () => {
      container.querySelector('.inventory-count-session-delete-btn')?.click()
    })
    await act(async () => {
      getButtonByText(container, 'Delete Count')?.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(deleteSessionMock).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[aria-labelledby="inventory-count-delete-title"]')).toBeTruthy()
    expect(container.textContent).toContain(
      'This inventory count has already been posted and cannot be deleted. You can correct it, or reverse it once that feature becomes available.',
    )
    expect(container.textContent).toContain('In progress')
    expect(container.textContent).toContain('Posted')
    expect(container.textContent).not.toContain('Inventory count deleted.')
    expect(listHomeSessionsMock).toHaveBeenCalledTimes(1)

    cleanup()
  })
})

describe('InventoryCountView home reversed status (P8.23.0 / P8.23.2)', () => {
  it('shows Reversed on home cards when reversedAt exists', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [],
      paused: [],
      recent: [
        sessionFixture({
          id: 'posted-reversed',
          status: 'posted',
          statusLabel: 'Posted',
          reversedAt: '2026-07-28T18:00:00.000Z',
          reversedBy: 'user-1',
          reversalReason: 'Posted in error',
          updatedAt: '2026-07-28T19:00:00.000Z',
          postedAt: '2026-07-21T12:00:00.000Z',
        }),
        sessionFixture({
          id: 'posted-normal',
          status: 'posted',
          statusLabel: 'Posted',
          postedAt: '2026-07-21T12:00:00.000Z',
          updatedAt: '2026-07-21T12:00:00.000Z',
        }),
      ],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    const reversedPill = container.querySelector('[data-inventory-count-home-status="reversed"]')
    expect(reversedPill).toBeTruthy()
    expect(reversedPill.textContent).toBe('Reversed')
    expect(reversedPill.className).toContain('is-reversed')

    const reversedTimestamp = container.querySelector('[data-inventory-count-home-timestamp="reversed"]')
    expect(reversedTimestamp).toBeTruthy()
    expect(reversedTimestamp.querySelector('dt')?.textContent).toBe('Reversed on')
    expect(reversedTimestamp.textContent).toContain('Reversed on')
    expect(reversedTimestamp.textContent).not.toContain('Last update')
    expect(reversedTimestamp.querySelector('dd')?.textContent).toContain(
      formatVenueDateTime('2026-07-28T18:00:00.000Z'),
    )

    const postedPills = Array.from(
      container.querySelectorAll('[data-inventory-count-home-status="posted"]'),
    )
    expect(postedPills).toHaveLength(1)
    expect(postedPills[0].textContent).toBe('Posted')
    expect(postedPills[0].className).not.toContain('is-reversed')

    const postedTimestamp = container.querySelector('[data-inventory-count-home-timestamp="updated"]')
    expect(postedTimestamp).toBeTruthy()
    expect(postedTimestamp.querySelector('dt')?.textContent).toBe('Last update')
    expect(postedTimestamp.textContent).not.toContain('Reversed on')

    cleanup()
  })

  it('keeps Last update on active and paused home cards', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [
        sessionFixture({
          id: 'active-1',
          status: 'in_progress',
          statusLabel: 'In progress',
          updatedAt: '2026-07-21T11:00:00.000Z',
        }),
      ],
      paused: [
        sessionFixture({
          id: 'paused-1',
          status: 'paused',
          statusLabel: 'Paused',
          pausedAt: '2026-07-21T11:30:00.000Z',
          updatedAt: '2026-07-21T11:30:00.000Z',
        }),
      ],
      recent: [],
    })

    const { container, cleanup } = render(createElement(InventoryCountView))
    await flush()

    const timestamps = Array.from(
      container.querySelectorAll('[data-inventory-count-home-timestamp]'),
    )
    expect(timestamps).toHaveLength(2)
    timestamps.forEach((node) => {
      expect(node.getAttribute('data-inventory-count-home-timestamp')).toBe('updated')
      expect(node.querySelector('dt')?.textContent).toBe('Last update')
      expect(node.textContent).not.toContain('Reversed on')
    })
    expect(container.querySelector('[data-inventory-count-home-status="reversed"]')).toBeNull()

    cleanup()
  })

  it('filters the count list and says when nothing matches', async () => {
    listHomeSessionsMock.mockResolvedValue({
      active: [sessionFixture({ id: 'bar-count', operatorName: 'Alex Manager', locations: ['Bar'] })],
      paused: [],
      recent: [sessionFixture({
        id: 'cellar-count',
        status: 'posted',
        statusLabel: 'Posted',
        operatorName: 'Nikos',
        locations: ['Cellar'],
        countTypeLabel: 'Full count',
      })],
    })

    const { container, cleanup } = render(createElement(InventoryCountView, { searchTerm: 'cellar' }))
    await flush()

    expect(container.textContent).toContain('Showing 1 of 2 counts.')
    expect(container.textContent).toContain('Nikos')
    expect(container.textContent).not.toContain('Alex Manager')

    cleanup()
    const missed = render(createElement(InventoryCountView, { searchTerm: 'missing-token' }))
    await flush()
    expect(missed.container.textContent).toContain('No counts match “missing-token”.')
    missed.cleanup()
  })
})
