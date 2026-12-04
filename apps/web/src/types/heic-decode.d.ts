/** heic-decode ships no types. It decodes a HEIC/HEIF's primary image to RGBA pixels (libheif, WebAssembly). */
declare module 'heic-decode' {
  type Decoded = { width: number; height: number; data: Uint8ClampedArray };
  function decode(input: { buffer: Buffer | ArrayBuffer | Uint8Array }): Promise<Decoded>;
  export default decode;
}
