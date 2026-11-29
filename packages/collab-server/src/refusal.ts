export class Refused extends Error {}

export function refuse(reason: string): never {
  throw new Refused(reason)
}

export class WorkBudget {
  private used = 0

  constructor(private limit: number) {}

  restrict(limit: number): void {
    this.limit = Math.min(this.limit, limit)
  }

  spend(amount: number): void {
    this.used += amount
    if (this.used > this.limit) refuse('inspection')
  }
}
