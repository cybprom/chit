// The footer's state from the browser's guess instead of the socket.
export const live = () => navigator.onLine
export const listen = (f: () => void) => addEventListener('offline', f)
