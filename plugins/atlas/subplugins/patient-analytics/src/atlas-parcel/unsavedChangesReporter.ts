import { watch, type Ref } from 'vue'

export const SET_DIRTY_MESSAGE = 'navigation:setDirty'

type DirtyMessageBus = {
  send?: (type: string, payload: { dirty: boolean }) => void
}

export const reportUnsavedChanges = (
  messageBus: DirtyMessageBus | undefined,
  isDirty: Readonly<Ref<boolean>>
): (() => void) => {
  if (typeof messageBus?.send !== 'function') return () => {}

  const send = (dirty: boolean) => messageBus.send?.(SET_DIRTY_MESSAGE, { dirty })
  const stop = watch(isDirty, send, { immediate: true })
  return () => {
    stop()
    send(false)
  }
}
