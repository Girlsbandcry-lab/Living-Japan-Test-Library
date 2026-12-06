import { packSha256 } from './region-pack-resources.js';

// LJ-DOWNLOADED-PUBLICATION: compare the delivered bytes before adopting an author file.
export async function installDownloadedFile(source, expectedSha256, install) {
  const input = typeof source?.arrayBuffer === 'function' ? await source.arrayBuffer() : source;
  let bytes;
  if (input instanceof ArrayBuffer) bytes = new Uint8Array(input).slice();
  else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength).slice();
  else throw new TypeError('请提供下载的原文件。');

  if (expectedSha256 != null && await packSha256(bytes) !== String(expectedSha256).toLowerCase())
    throw new Error('下载的文件与发布时的内容不一致，请重新下载。');

  return install(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}
