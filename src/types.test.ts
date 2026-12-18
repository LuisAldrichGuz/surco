import { expect, it } from 'vitest'
import { estimate } from './types'

it('estima la rola que va sonando', () => {
  expect(estimate([60_000, 120_000], 30)).toEqual({ index: 0, fraction: 0.5 })
  expect(estimate([60_000, 120_000], 120)).toEqual({ index: 1, fraction: 0.5 })
  expect(estimate([60_000, 120_000], 999)).toEqual({ index: 1, fraction: 1 })
  expect(estimate([60_000, undefined], 10)).toBeNull()
})
