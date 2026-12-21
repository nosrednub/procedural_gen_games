// Paints the flora atlas's pixels off the main thread (flora-load.ts).
import { floraAtlasData } from './flora-paint';

self.onmessage = (e: MessageEvent<number>) => {
  (self as unknown as Worker).postMessage('painting');
  const d = floraAtlasData(e.data);
  (self as unknown as Worker).postMessage(d, [d.colour.buffer, d.normal.buffer]);
};
