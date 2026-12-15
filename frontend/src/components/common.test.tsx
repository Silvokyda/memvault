import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Failure, Loading, Pagination, StatusChip } from './common'

afterEach(cleanup)

it('provides named loading and retry states', () => {
  const retry = vi.fn()
  render(<><Loading label="Loading memories…" /><Failure error={new Error('Database unavailable')} retry={retry} /></>)
  expect(screen.getByRole('status')).toHaveTextContent('Loading memories')
  expect(screen.getByRole('alert')).toHaveTextContent('Database unavailable')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(retry).toHaveBeenCalledOnce()
})

it('provides explicit status and an accessible paginated range', () => {
  const page = vi.fn()
  render(<><StatusChip status="superseded" /><Pagination page={2} size={25} total={26} onPage={page} /></>)
  expect(screen.getByText('superseded')).toBeInTheDocument()
  expect(screen.getByText('26–26 of 26')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Next page' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Previous page' }))
  expect(page).toHaveBeenCalledWith(1)
})
