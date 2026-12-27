import { useCallback, useSyncExternalStore } from 'react'
import { getExamSessionEngine } from './ExamSessionEngine.js'

export function useExamSession(customEngine) {
  const engine = customEngine || getExamSessionEngine()

  const subscribe = useCallback((listener) => engine.subscribe(listener), [engine])
  const getSnapshot = useCallback(() => engine.getState(), [engine])

  const state = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const dispatch = useCallback((command) => engine.dispatch(command), [engine])

  return { state, dispatch, engine }
}
