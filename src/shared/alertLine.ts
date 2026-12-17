/**
 * Stub for "Create alert from this line".
 * Lane B owns real alerts. This only fans the line out to subscribers.
 * The main process calls emitAlertFromLine from the create-alert-from-line command.
 * The Breakdown event log also dispatches ALERT_FROM_LINE_EVENT in the page.
 */

export interface AlertFromLine {
  line: string
  at: number
}

export type AlertFromLineHandler = (alert: AlertFromLine) => void

export const ALERT_FROM_LINE_EVENT = "lorekeeper-alert-from-line"

const handlers = new Set<AlertFromLineHandler>()

export function onAlertFromLine(handler: AlertFromLineHandler): () => void {
  handlers.add(handler)
  return () => handlers.delete(handler)
}

export function emitAlertFromLine(line: string, at = Date.now()): AlertFromLine {
  const alert = { line, at }
  for (const handler of handlers) handler(alert)
  return alert
}
