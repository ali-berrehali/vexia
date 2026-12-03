/**
 * Message ids for the chat. Kept in a plain module (not a component)
 * so the React Compiler purity lint does not flag the timestamp
 * calls: ids only need to be unique within a session, never stable
 * across renders.
 */
let messageCounter = 0

export function newMessageId(suffix: string): string {
  messageCounter += 1
  return `m-${Date.now()}-${messageCounter}-${suffix}`
}
