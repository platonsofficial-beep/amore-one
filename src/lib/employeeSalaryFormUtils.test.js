import { describe, expect, it } from 'vitest'
import { canAssignManagerInviteRole } from './permissions'
import { resolveEmployeeSalaryForSave } from './employeeSalaryFormUtils'

describe('employee salary form privacy', () => {
  it('reuses the existing Owner/GM gate for form salary visibility', () => {
    expect(canAssignManagerInviteRole('owner')).toBe(true)
    expect(canAssignManagerInviteRole('general_manager')).toBe(true)
    expect(canAssignManagerInviteRole('manager')).toBe(false)
    expect(canAssignManagerInviteRole('host')).toBe(false)
    expect(canAssignManagerInviteRole('staff')).toBe(false)
  })

  it('submits the form salary for authorized editors', () => {
    expect(resolveEmployeeSalaryForSave({
      canViewSalary: true,
      formSalary: '42000',
      existingSalary: '10000',
      isEditing: true,
    })).toBe(42000)

    expect(resolveEmployeeSalaryForSave({
      canViewSalary: true,
      formSalary: '',
      existingSalary: '10000',
      isEditing: false,
    })).toBe(null)
  })

  it('omits salary when an unauthorized editor saves', () => {
    expect(resolveEmployeeSalaryForSave({
      canViewSalary: false,
      formSalary: '',
      existingSalary: '42000',
      isEditing: true,
    })).toBeUndefined()

    expect(resolveEmployeeSalaryForSave({
      canViewSalary: false,
      formSalary: '999',
      existingSalary: '42000',
      isEditing: true,
    })).toBeUndefined()
  })

  it('does not invent a salary on unauthorized create', () => {
    expect(resolveEmployeeSalaryForSave({
      canViewSalary: false,
      formSalary: '999',
      existingSalary: '',
      isEditing: false,
    })).toBeUndefined()
  })
})

import { resolvePrivateTextForSave } from './employeeSalaryFormUtils'

describe('private text (emergency contact / notes) save protection', () => {
  it('omits when editing and the value was hidden/empty, preserving stored data', () => {
    expect(resolvePrivateTextForSave({ formValue: '', loadedValue: '', isEditing: true })).toBeUndefined()
    expect(resolvePrivateTextForSave({ formValue: 'Not provided', loadedValue: '', isEditing: true })).toBeUndefined()
    expect(resolvePrivateTextForSave({ formValue: '', loadedValue: 'No notes yet.', isEditing: true })).toBeUndefined()
  })

  it('allows a deliberate clear when the loaded value was visible', () => {
    expect(resolvePrivateTextForSave({ formValue: '', loadedValue: 'Maria 99123456', isEditing: true })).toBe('')
  })

  it('saves real values and never stores sentinels on create', () => {
    expect(resolvePrivateTextForSave({ formValue: ' Maria ', loadedValue: '', isEditing: true })).toBe('Maria')
    expect(resolvePrivateTextForSave({ formValue: 'Not provided', loadedValue: '', isEditing: false })).toBe('')
    expect(resolvePrivateTextForSave({ formValue: 'Note', loadedValue: '', isEditing: false })).toBe('Note')
  })
})
