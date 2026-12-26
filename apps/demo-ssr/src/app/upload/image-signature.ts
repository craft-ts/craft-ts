const SIGNATURES = [
  { extension: 'png', bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { extension: 'jpg', bytes: [0xff, 0xd8, 0xff] },
];

/** The extension its first bytes give an image, whatever the browser says. */
export async function imageExtension(
  file: Pick<Blob, 'size' | 'arrayBuffer'>,
): Promise<string | undefined> {
  const head = new Uint8Array(
    await file.arrayBuffer(),
    0,
    Math.min(8, file.size),
  );
  return SIGNATURES.find(({ bytes }) =>
    bytes.every((byte, index) => head[index] === byte),
  )?.extension;
}
