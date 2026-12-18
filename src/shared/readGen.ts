/** A log switch bumps this so an in-flight async read can tell it is stale. */
export class ReadGeneration {
  private n = 0

  bump(): number {
    this.n += 1
    return this.n
  }

  get current(): number {
    return this.n
  }

  isCurrent(token: number): boolean {
    return token === this.n
  }
}
