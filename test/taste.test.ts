import { describe, expect, it } from "vitest";
import { toVec } from "../src/taste";

describe("toVec", () => {
  const floats = [0.5, -1, 2, 0.125];
  const buf = new Float32Array(floats).buffer;

  it("reads D1's byte-array form", () => {
    const asD1 = Array.from(new Uint8Array(buf));
    expect(Array.from(toVec(asD1))).toEqual(floats);
  });

  it("reads an ArrayBuffer", () => {
    expect(Array.from(toVec(buf))).toEqual(floats);
  });

  it("reads a byte view that does not start at offset 0", () => {
    const padded = new Uint8Array(buf.byteLength + 1);
    padded.set(new Uint8Array(buf), 1);
    expect(Array.from(toVec(padded.subarray(1)))).toEqual(floats);
  });
});
