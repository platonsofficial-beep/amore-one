import { Children, Fragment, isValidElement } from 'react'

function flattenLabel(node) {
  if (node == null || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return `${node}`
  if (Array.isArray(node)) return node.map(flattenLabel).join('')
  if (isValidElement(node)) return flattenLabel(node.props?.children)
  return ''
}

/** Parse <option>/<optgroup> children into groups of plain options. */
export function parseOneSelectOptions(children) {
  const groups = []
  let current = null
  const ensureGroup = (label = null) => {
    if (!current || current.label !== label) {
      current = { label, options: [] }
      groups.push(current)
    }
    return current
  }
  const walk = (node, groupLabel) => {
    Children.forEach(node, (child) => {
      if (!isValidElement(child)) return
      if (child.type === Fragment) {
        walk(child.props?.children, groupLabel)
        return
      }
      if (child.type === 'optgroup') {
        walk(child.props?.children, flattenLabel(child.props?.label) || '')
        current = null
        return
      }
      if (child.type !== 'option') return
      const label = flattenLabel(child.props?.label ?? child.props?.children).trim()
      const rawValue = child.props?.value
      ensureGroup(groupLabel).options.push({
        value: rawValue == null ? label : `${rawValue}`,
        label,
        disabled: Boolean(child.props?.disabled),
      })
    })
  }
  walk(children, null)
  return groups.filter((group) => group.options.length > 0)
}

