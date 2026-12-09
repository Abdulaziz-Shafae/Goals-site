// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { GoalForm } from '../src/forms'
import { goalDefaults } from '../src/model'

afterEach(cleanup)

it('submits a title-only goal using binary completion by default', async () => {
  const submit = vi.fn(async () => {})
  render(<GoalForm goal={goalDefaults()} submit={submit} editing={false} t={key => key} files={false} />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: '  Take a road trip  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add goal' }))
  await waitFor(() => expect(submit).toHaveBeenCalledWith(expect.objectContaining({
    title: 'Take a road trip', method: 'completion', target: null, due: '', status: 'active',
  })))
})

it('rejects a fractional count target', () => {
  const submit = vi.fn(async () => {})
  render(<GoalForm goal={goalDefaults()} submit={submit} editing={false} t={key => key} files={false} />)
  fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Calls' } })
  fireEvent.change(screen.getByLabelText('Measurement'), { target: { value: 'count' } })
  fireEvent.change(screen.getByLabelText('Target'), { target: { value: '3.5' } })
  fireEvent.click(screen.getByRole('button', { name: 'Add goal' }))
  expect(screen.getByRole('alert').textContent).toBe('Enter a valid value.')
  expect(submit).not.toHaveBeenCalled()
})
