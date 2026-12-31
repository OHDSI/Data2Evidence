import { describe, expect, it } from 'vitest'
import {
  BUILDER_ENTRY_KEY,
  createOwnRouteTracker,
  isBuilderEntry,
  isSyntheticPopState,
  leaveBuilderEntry,
  pushBuilderEntry,
  routeOf,
} from '../explorationHistory'

const fakeHistory = (state: unknown) => {
  const calls: string[] = []
  const history = {
    state,
    pushState(next: unknown, _title: string, url?: string) {
      calls.push(`push:${url ?? ''}`)
      history.state = next
    },
    back() {
      calls.push('back')
    },
  }
  return { history, calls }
}

describe('explorationHistory', () => {
  it('pushes a builder entry that keeps the host router state', () => {
    const { history, calls } = fakeHistory({ current: '/plugins/patient-analytics/', position: 3 })

    pushBuilderEntry(history)

    expect(calls).toEqual(['push:'])
    expect(history.state).toEqual({ current: '/plugins/patient-analytics/', position: 3, [BUILDER_ENTRY_KEY]: true })
  })

  it('pushes onto a null history state', () => {
    const { history } = fakeHistory(null)

    pushBuilderEntry(history)

    expect(isBuilderEntry(history.state)).toBe(true)
  })

  it('does not push a second entry while the builder entry is current', () => {
    const { history, calls } = fakeHistory({ [BUILDER_ENTRY_KEY]: true })

    pushBuilderEntry(history)

    expect(calls).toEqual([])
  })

  it('recognises only the builder entry', () => {
    expect(isBuilderEntry({ [BUILDER_ENTRY_KEY]: true })).toBe(true)
    expect(isBuilderEntry({ position: 3 })).toBe(false)
    expect(isBuilderEntry(null)).toBe(false)
    expect(isBuilderEntry('builder')).toBe(false)
  })

  it('goes back when it leaves the builder entry', () => {
    const { history, calls } = fakeHistory({ [BUILDER_ENTRY_KEY]: true })

    expect(leaveBuilderEntry(history)).toBe(true)
    expect(calls).toEqual(['back'])
  })

  it('does nothing when the builder entry is not current', () => {
    const { history, calls } = fakeHistory({ position: 3 })

    expect(leaveBuilderEntry(history)).toBe(false)
    expect(calls).toEqual([])
  })

  it('treats a popstate that single-spa dispatched as synthetic', () => {
    const event = Object.assign(new PopStateEvent('popstate', { state: {} }), { singleSpa: true })

    expect(isSyntheticPopState(event)).toBe(true)
  })

  it('treats a browser Back or Forward popstate as real', () => {
    expect(isSyntheticPopState(new PopStateEvent('popstate', { state: { [BUILDER_ENTRY_KEY]: true } }))).toBe(false)
    expect(isSyntheticPopState(Object.assign(new PopStateEvent('popstate'), { singleSpa: 'yes' }))).toBe(false)
  })

  it('compares routes without the query and the trailing slash', () => {
    const route = (url: string) => routeOf(new URL(url, 'https://atlas.example'))

    expect(route('/atlas/#/plugins/patient-analytics/?datasetId=1')).toBe(route('/atlas/#/plugins/patient-analytics'))
    expect(route('/atlas/#/concepts')).not.toBe(route('/atlas/#/plugins/patient-analytics/'))
  })

  it('ignores a move to another page, and the move that the host makes back from it', () => {
    let url = new URL('https://atlas.example/atlas/#/plugins/patient-analytics/')
    const tracker = createOwnRouteTracker(() => url)
    const moveTo = (hash: string) => {
      url = new URL(hash, url)
      return tracker.isMoveInsideOwnRoute()
    }

    expect(moveTo('#/plugins/patient-analytics/?datasetId=1')).toBe(true)
    expect(moveTo('#/concepts')).toBe(false)
    expect(moveTo('#/plugins/patient-analytics')).toBe(false)
    expect(moveTo('#/plugins/patient-analytics/')).toBe(true)
  })
})
