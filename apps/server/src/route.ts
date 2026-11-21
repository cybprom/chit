// The group a request names. The Worker routes on it and the object reads it again, so
// both agree on which group a socket opened (ADR-0018).
const GROUP = /^\/g\/([A-Za-z0-9_-]{1,128})$/

export const groupFrom = (url: string): string | undefined => GROUP.exec(new URL(url).pathname)?.[1]
