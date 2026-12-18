export function pathToFileURL (path) {
  const url = new URL('file:///')
  url.pathname = path
  return url
}
