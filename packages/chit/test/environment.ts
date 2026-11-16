// Type-checked with the core. Each line fails the build the day its global resolves (I14).

// @ts-expect-error no DOM
window
// @ts-expect-error no DOM
document
// @ts-expect-error no DOM
indexedDB
// @ts-expect-error no DOM
WebSocket
// @ts-expect-error no DOM or Node
crypto
// @ts-expect-error no DOM or Node
setTimeout
// @ts-expect-error no DOM or Node
console
// @ts-expect-error no Node
process

export {}
