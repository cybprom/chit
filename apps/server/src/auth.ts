// ┌──────────────────────────────────────────────────────────────────────────┐
// │ DEV STUB. NOT AUTHENTICATION. Every socket is let in, to any group, and   │
// │ may send records under any replica and author. I12 and I13 do not hold.   │
// │ Do not deploy this anywhere reachable. Replaced by challenge-response     │
// │ on the socket (ADR-0007, ARCHITECTURE §10).                               │
// └──────────────────────────────────────────────────────────────────────────┘
export const AUTH_IS_DEV_STUB = true

export const authorize = (_request: Request, _group: string): boolean => AUTH_IS_DEV_STUB
