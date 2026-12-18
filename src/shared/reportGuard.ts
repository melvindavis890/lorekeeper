/**
 * Renderer errors that report themselves can throw again.
 * Depth stops the loop, and the cap stops a broken frame from filling the disk.
 */
export function createReportGuard(report: (message: string) => void, limit = 8): (message: string) => boolean {
  let depth = 0
  let sent = 0
  return (message: string) => {
    if (depth > 0 || sent >= limit) return false
    depth += 1
    sent += 1
    try {
      report(message)
      return true
    } finally {
      depth -= 1
    }
  }
}
