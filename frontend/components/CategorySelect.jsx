'use client'

import { useEffect, useRef, useState } from 'react'
import { ChevronDown, Trash2 } from 'lucide-react'
import { request } from '@/lib/apiClient'
import ConfirmDialog from '@/components/ConfirmDialog'

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// What deleting would do, in plain words.
function consequence({ transactions, bills, budgets }) {
  if (!transactions && !bills && !budgets) return 'Nothing uses it yet.'
  const kept = [transactions && count(transactions, 'transaction'), bills && count(bills, 'bill')].filter(Boolean).join(' and ')
  return [
    kept && `${kept} will stay, without a category.`,
    budgets && `${count(budgets, 'budget')} for it will be deleted.`
  ].filter(Boolean).join(' ')
}

// A category dropdown where the categories a person added themselves can also
// be deleted. A native <select> can't hold buttons, hence the custom list. The
// built-in categories are shared by everyone, so they have no delete button.
export default function CategorySelect({ categories, value, onChange, onDeleted, placeholder = 'Category', className = '' }) {
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(null) // { category, usage } waiting for confirmation
  const [error, setError] = useState('')
  const box = useRef(null)
  const selected = categories.find((c) => String(c.id) === String(value))

  useEffect(() => {
    if (!open) return
    const closeOutside = (e) => { if (!box.current.contains(e.target)) setOpen(false) }
    const closeOnEscape = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', closeOutside)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeOutside)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  function choose(id) {
    onChange(id)
    setOpen(false)
  }

  async function askToDelete(category) {
    setError('')
    try {
      const data = await request(`/categories/${category.id}/usage/get`)
      setOpen(false)
      setPending({ category, usage: data.usage })
    } catch (err) {
      setError(err.message || 'Could not check this category')
    }
  }

  async function confirmDelete() {
    const { category } = pending
    setPending(null)
    try {
      await request(`/categories/${category.id}/delete`, { method: 'POST' })
      if (String(value) === String(category.id)) onChange('')
      onDeleted(category.id)
    } catch (err) {
      setError(err.message || 'Could not delete this category')
      setOpen(true)
    }
  }

  const optionClass = (active) => `min-w-0 flex-1 truncate px-3 py-2 text-left text-sm ${active ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'text-gray-700 dark:text-gray-200'}`

  return (
    <div ref={box} className="relative w-full min-w-0">
      <button
        type="button"
        onClick={() => { setError(''); setOpen((v) => !v) }}
        aria-haspopup="true"
        aria-expanded={open}
        className={`flex w-full items-center justify-between gap-2 text-left ${className}`}
      >
        <span className="truncate">{selected ? selected.name : placeholder}</span>
        <ChevronDown size={14} className="shrink-0 text-gray-400" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 min-w-44 rounded-lg border border-gray-200 bg-white py-1 shadow-lg dark:border-gray-600 dark:bg-gray-800">
          {error && <p role="alert" className="px-3 py-1 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}
          <ul className="max-h-52 overflow-y-auto">
            <li className="flex">
              <button type="button" onClick={() => choose('')} className={`${optionClass(!selected)} hover:bg-gray-50 dark:hover:bg-gray-700`}>
                No category
              </button>
            </li>
            {categories.map((c) => (
              <li key={c.id} className="flex items-center pr-1 hover:bg-gray-50 dark:hover:bg-gray-700">
                <button type="button" onClick={() => choose(String(c.id))} className={optionClass(selected?.id === c.id)}>
                  {c.name}
                </button>
                {c.user_id !== null && (
                  <button type="button" onClick={() => askToDelete(c)} aria-label={`Delete ${c.name}`} title="Delete category" className="shrink-0 rounded-md p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-900/30">
                    <Trash2 size={14} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && !open && <p role="alert" className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">{error}</p>}

      <ConfirmDialog
        open={!!pending}
        title={pending ? `Delete "${pending.category.name}"?` : ''}
        message={pending ? consequence(pending.usage) : ''}
        confirmLabel="Delete"
        onConfirm={confirmDelete}
        onCancel={() => setPending(null)}
      />
    </div>
  )
}
