import { watch, type Ref } from 'vue'

/** Atlas3 (OHDSI/Atlas3#625) asks before it leaves a plugin that reported `dirty: true`. */
export const SET_DIRTY_MESSAGE = 'navigation:setDirty'

type DirtyMessageBus = {
  send?: (type: string, payload: { dirty: boolean }) => void
}

/**
 * Tells the Atlas3 host whether this plugin holds unsaved changes, now and on
 * each change, until the returned function is called.
 *
 * Do not make this watcher synchronous. The dirty getter reads the whole filter
 * model, and it throws on a card that a mutation has only half added. A
 * synchronous read then breaks the mutation, and the card is lost.
 */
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
