// hls.js ships types only for its full build; the light build has the same API
// minus features VanityTV does not use (DRM, alternate audio, in-stream subtitles).
declare module 'hls.js/light' {
  export * from 'hls.js';
  export { default } from 'hls.js';
}
